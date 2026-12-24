import { q } from './db.js';
import { getScore, getCurrentGame } from './matchState.js';
import { classifyMatchIntent } from './ai.js';

const REFUSAL_TEXT =
  "I can only answer questions from the current game's stored ball-by-ball data (score, top scorer, top bowler, boundaries, extras, wickets, last ball, last over, a specific over, or a player's stats in this game). I don't have the data to answer that.";

function fmtOvers(legalBalls) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export async function answerMatchQuestion(matchId, question) {
  const g = getCurrentGame();
  const intentObj = await classifyMatchIntent(question);
  const { intent, over, innings, player, source } = intentObj;

  if (intent === 'refuse') {
    return { answer: REFUSAL_TEXT, intent: 'refuse', game: g, source };
  }

  const [{ total: ballCount }] = await q(
    `SELECT COUNT(*)::int AS total FROM balls WHERE match_id = $1 AND game = $2`,
    [matchId, g],
  );
  if (ballCount === 0) {
    return {
      answer: `No balls have been bowled yet in game ${g}.`,
      intent,
      game: g,
      source,
    };
  }

  if (intent === 'score') {
    const s = getScore();
    const needed = s.target !== null ? Math.max(0, s.target - s.runs) : 0;
    const targetText =
      s.target !== null
        ? ` Target: ${s.target} (${needed} run${needed === 1 ? '' : 's'} needed).`
        : '';
    return {
      answer: `Game ${g}, Innings ${s.innings}: ${s.battingTeam} are ${s.runs}/${s.wickets} in ${s.overs} overs (run rate ${s.runRate}).${targetText}`,
      intent,
      game: g,
      source,
    };
  }

  if (intent === 'top_scorer') {
    const rows = await q(
      `SELECT data->>'batter' AS batter,
              (data->>'innings')::int AS innings,
              SUM((data->>'batterRuns')::int)::int AS runs,
              COUNT(*) FILTER (WHERE data->>'extra' IS NULL)::int AS balls,
              COUNT(*) FILTER (WHERE (data->>'batterRuns')::int = 4)::int AS fours,
              COUNT(*) FILTER (WHERE (data->>'batterRuns')::int = 6)::int AS sixes
       FROM balls
       WHERE match_id = $1 AND game = $2
       GROUP BY data->>'batter', (data->>'innings')::int
       ORDER BY runs DESC, balls ASC, batter ASC
       LIMIT 2`,
      [matchId, g],
    );
    if (!rows.length) {
      return { answer: `No batting data recorded yet in game ${g}.`, intent, game: g, source };
    }
    const top = rows[0];
    const tie = rows[1] && rows[1].runs === top.runs
      ? ` Tied with ${rows[1].batter} (Innings ${rows[1].innings}, ${rows[1].runs} runs off ${rows[1].balls} balls).`
      : '';
    return {
      answer: `Top scorer in game ${g}: ${top.batter} (Innings ${top.innings}) with ${top.runs} run${top.runs === 1 ? '' : 's'} off ${top.balls} ball${top.balls === 1 ? '' : 's'} (${top.fours} four${top.fours === 1 ? '' : 's'}, ${top.sixes} six${top.sixes === 1 ? '' : 'es'}).${tie}`,
      intent,
      game: g,
      source,
    };
  }

  if (intent === 'top_bowler') {
    const rows = await q(
      `SELECT data->>'bowler' AS bowler,
              (data->>'innings')::int AS innings,
              COUNT(*) FILTER (WHERE (data->>'wicket')::boolean)::int AS wickets,
              SUM((data->>'runs')::int)::int AS runs,
              COUNT(*) FILTER (WHERE data->>'extra' IS NULL)::int AS legal_balls
       FROM balls
       WHERE match_id = $1 AND game = $2
       GROUP BY data->>'bowler', (data->>'innings')::int
       ORDER BY wickets DESC, runs ASC, bowler ASC
       LIMIT 2`,
      [matchId, g],
    );
    if (!rows.length || rows[0].wickets === 0) {
      return { answer: `No wickets have fallen yet in game ${g}.`, intent, game: g, source };
    }
    const top = rows[0];
    const tie = rows[1] && rows[1].wickets === top.wickets
      ? ` Tied on wickets with ${rows[1].bowler} (${rows[1].wickets}/${rows[1].runs} in ${fmtOvers(rows[1].legal_balls)} ov).`
      : '';
    return {
      answer: `Top bowler in game ${g}: ${top.bowler} (Innings ${top.innings}) with ${top.wickets} wicket${top.wickets === 1 ? '' : 's'} for ${top.runs} run${top.runs === 1 ? '' : 's'} in ${fmtOvers(top.legal_balls)} overs.${tie}`,
      intent,
      game: g,
      source,
    };
  }

  if (intent === 'boundaries') {
    const [row] = await q(
      `SELECT
         COUNT(*) FILTER (WHERE (data->>'batterRuns')::int = 4)::int AS fours,
         COUNT(*) FILTER (WHERE (data->>'batterRuns')::int = 6)::int AS sixes
       FROM balls
       WHERE match_id = $1 AND game = $2`,
      [matchId, g],
    );
    const total = row.fours + row.sixes;
    return {
      answer: `In game ${g}, there have been ${total} boundar${total === 1 ? 'y' : 'ies'}: ${row.fours} four${row.fours === 1 ? '' : 's'} and ${row.sixes} six${row.sixes === 1 ? '' : 'es'}.`,
      intent,
      game: g,
      source,
    };
  }

  if (intent === 'extras') {
    const [row] = await q(
      `SELECT
         COUNT(*) FILTER (WHERE data->>'extra' = 'wide')::int AS wides,
         COUNT(*) FILTER (WHERE data->>'extra' = 'noball')::int AS noballs,
         COALESCE(SUM((data->>'runs')::int) FILTER (WHERE data->>'extra' IS NOT NULL), 0)::int AS extra_runs
       FROM balls
       WHERE match_id = $1 AND game = $2`,
      [matchId, g],
    );
    return {
      answer: `Game ${g} has ${row.extra_runs} extra run${row.extra_runs === 1 ? '' : 's'} (${row.wides} wide${row.wides === 1 ? '' : 's'}, ${row.noballs} no-ball${row.noballs === 1 ? '' : 's'}).`,
      intent,
      game: g,
      source,
    };
  }

  if (intent === 'wickets') {
    const [{ total }] = await q(
      `SELECT COUNT(*)::int AS total
       FROM balls
       WHERE match_id = $1 AND game = $2 AND (data->>'wicket')::boolean = true`,
      [matchId, g],
    );
    if (total === 0) {
      return { answer: `No wickets have fallen yet in game ${g}.`, intent, game: g, source };
    }
    const recent = await q(
      `SELECT (data->>'innings')::int AS innings,
              (data->>'over')::int AS over,
              (data->>'ball')::int AS ball,
              data->>'batter' AS batter,
              data->>'bowler' AS bowler
       FROM balls
       WHERE match_id = $1 AND game = $2 AND (data->>'wicket')::boolean = true
       ORDER BY seq DESC
       LIMIT 5`,
      [matchId, g],
    );
    const list = recent
      .map((w) => `${w.batter} (b ${w.bowler}, Inn ${w.innings} ${w.over}.${w.ball})`)
      .join('; ');
    return {
      answer: `${total} wicket${total === 1 ? '' : 's'} have fallen in game ${g}. Most recent: ${list}.`,
      intent,
      game: g,
      source,
    };
  }

  if (intent === 'last_ball') {
    const [{ data: b }] = await q(
      `SELECT data FROM balls WHERE match_id = $1 AND game = $2 ORDER BY seq DESC LIMIT 1`,
      [matchId, g],
    );
    const outcome = b.wicket
      ? 'a WICKET'
      : b.extra
        ? `a ${b.extra} (${b.runs} run${b.runs === 1 ? '' : 's'})`
        : `${b.runs} run${b.runs === 1 ? '' : 's'}`;
    return {
      answer: `Latest ball (Game ${g}, Innings ${b.innings}, ${b.over}.${b.ball}): ${b.bowler} to ${b.batter} — ${outcome}. Score: ${b.score.runs}/${b.score.wickets} (${b.score.overs}).`,
      intent,
      game: g,
      source,
    };
  }

  if (intent === 'last_over' || intent === 'over_runs') {
    let targetInnings = innings;
    let targetOver = over;
    if (intent === 'last_over') {
      const [latest] = await q(
        `SELECT (data->>'innings')::int AS innings, (data->>'over')::int AS over
         FROM balls WHERE match_id = $1 AND game = $2 ORDER BY seq DESC LIMIT 1`,
        [matchId, g],
      );
      targetInnings = latest.innings;
      targetOver = latest.over;
    } else if (!targetInnings) {
      targetInnings = getScore().innings;
    }

    const [row] = await q(
      `SELECT
         COUNT(*)::int AS deliveries,
         COALESCE(SUM((data->>'runs')::int), 0)::int AS runs,
         COUNT(*) FILTER (WHERE (data->>'wicket')::boolean)::int AS wickets,
         COUNT(*) FILTER (WHERE (data->>'batterRuns')::int = 4)::int AS fours,
         COUNT(*) FILTER (WHERE (data->>'batterRuns')::int = 6)::int AS sixes,
         COUNT(*) FILTER (WHERE data->>'extra' IS NOT NULL)::int AS extras
       FROM balls
       WHERE match_id = $1 AND game = $2
         AND (data->>'innings')::int = $3
         AND (data->>'over')::int = $4`,
      [matchId, g, targetInnings, targetOver],
    );
    if (!row || row.deliveries === 0) {
      return {
        answer: `Over ${targetOver} of Innings ${targetInnings} has not been bowled yet in game ${g}.`,
        intent,
        game: g,
        source,
      };
    }
    return {
      answer: `Game ${g}, Innings ${targetInnings}, Over ${targetOver}: ${row.runs} run${row.runs === 1 ? '' : 's'} and ${row.wickets} wicket${row.wickets === 1 ? '' : 's'} from ${row.deliveries} deliver${row.deliveries === 1 ? 'y' : 'ies'} (${row.fours} four${row.fours === 1 ? '' : 's'}, ${row.sixes} six${row.sixes === 1 ? '' : 'es'}, ${row.extras} extra${row.extras === 1 ? '' : 's'}).`,
      intent,
      game: g,
      source,
    };
  }

  if (intent === 'player_stats') {
    const [bat] = await q(
      `SELECT data->>'batter' AS name,
              COALESCE(SUM((data->>'batterRuns')::int), 0)::int AS runs,
              COUNT(*) FILTER (WHERE data->>'extra' IS NULL)::int AS balls,
              COUNT(*) FILTER (WHERE (data->>'batterRuns')::int = 4)::int AS fours,
              COUNT(*) FILTER (WHERE (data->>'batterRuns')::int = 6)::int AS sixes
       FROM balls
       WHERE match_id = $1 AND game = $2 AND LOWER(data->>'batter') = LOWER($3)
       GROUP BY data->>'batter'`,
      [matchId, g, player],
    );
    const [bowl] = await q(
      `SELECT data->>'bowler' AS name,
              COUNT(*) FILTER (WHERE (data->>'wicket')::boolean)::int AS wickets,
              COALESCE(SUM((data->>'runs')::int), 0)::int AS runs,
              COUNT(*) FILTER (WHERE data->>'extra' IS NULL)::int AS legal_balls
       FROM balls
       WHERE match_id = $1 AND game = $2 AND LOWER(data->>'bowler') = LOWER($3)
       GROUP BY data->>'bowler'`,
      [matchId, g, player],
    );
    if (!bat && !bowl) {
      return {
        answer: `I don't have any stored ball-by-ball stats for ${player} in game ${g}.`,
        intent,
        game: g,
        source,
      };
    }
    const parts = [];
    if (bat) {
      parts.push(
        `batted for ${bat.runs} run${bat.runs === 1 ? '' : 's'} off ${bat.balls} ball${bat.balls === 1 ? '' : 's'} (${bat.fours} four${bat.fours === 1 ? '' : 's'}, ${bat.sixes} six${bat.sixes === 1 ? '' : 'es'})`,
      );
    }
    if (bowl) {
      parts.push(
        `bowled ${fmtOvers(bowl.legal_balls)} overs taking ${bowl.wickets} wicket${bowl.wickets === 1 ? '' : 's'} for ${bowl.runs} run${bowl.runs === 1 ? '' : 's'}`,
      );
    }
    const displayName = bat?.name || bowl?.name || player;
    return {
      answer: `In game ${g}, ${displayName} has ${parts.join(' and ')}.`,
      intent,
      game: g,
      source,
    };
  }

  return { answer: REFUSAL_TEXT, intent: 'refuse', game: g, source };
}
