import { q } from './db.js';
import { getCurrentGame } from './matchState.js';
import { generateInningsSummary } from './ai.js';

const summaryCache = new Map();
const MAX_CACHE_ENTRIES = 20;

function fmtOvers(legalBalls) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export async function getInningsSummary(matchId, { game, innings, useAi = true } = {}) {
  const targetGame = Number.isInteger(game) && game >= 1 ? game : getCurrentGame();
  let targetInnings = innings === 1 || innings === 2 ? innings : null;

  if (!targetInnings) {
    const [latest] = await q(
      `SELECT (data->>'innings')::int AS innings
       FROM balls WHERE match_id = $1 AND game = $2 ORDER BY seq DESC LIMIT 1`,
      [matchId, targetGame],
    );
    targetInnings = latest?.innings || 1;
  }

  const [lastBallRow] = await q(
    `SELECT data, (SELECT COUNT(*)::int FROM balls WHERE match_id = $1 AND game = $2 AND (data->>'innings')::int = $3) AS total
     FROM balls
     WHERE match_id = $1 AND game = $2 AND (data->>'innings')::int = $3
     ORDER BY seq DESC
     LIMIT 1`,
    [matchId, targetGame, targetInnings],
  );

  if (!lastBallRow) {
    return {
      empty: true,
      game: targetGame,
      innings: targetInnings,
      summary: `No balls have been bowled yet in Game ${targetGame}, Innings ${targetInnings}.`,
      highlights: [],
      source: 'template',
      ballCount: 0,
    };
  }

  const ballCount = lastBallRow.total;
  const lastBall = lastBallRow.data;
  const cacheKey = `${matchId}:${targetGame}:${targetInnings}:${ballCount}`;
  if (summaryCache.has(cacheKey)) {
    return summaryCache.get(cacheKey);
  }

  const [totals] = await q(
    `SELECT
       COUNT(*) FILTER (WHERE (data->>'batterRuns')::int = 4)::int AS fours,
       COUNT(*) FILTER (WHERE (data->>'batterRuns')::int = 6)::int AS sixes,
       COUNT(*) FILTER (WHERE data->>'extra' = 'wide')::int AS wides,
       COUNT(*) FILTER (WHERE data->>'extra' = 'noball')::int AS noballs
     FROM balls
     WHERE match_id = $1 AND game = $2 AND (data->>'innings')::int = $3`,
    [matchId, targetGame, targetInnings],
  );

  const [topBatterRow] = await q(
    `SELECT data->>'batter' AS name,
            SUM((data->>'batterRuns')::int)::int AS runs,
            COUNT(*) FILTER (WHERE data->>'extra' IS NULL)::int AS balls,
            COUNT(*) FILTER (WHERE (data->>'batterRuns')::int = 4)::int AS fours,
            COUNT(*) FILTER (WHERE (data->>'batterRuns')::int = 6)::int AS sixes
     FROM balls
     WHERE match_id = $1 AND game = $2 AND (data->>'innings')::int = $3
     GROUP BY data->>'batter'
     ORDER BY runs DESC, balls ASC, name ASC
     LIMIT 1`,
    [matchId, targetGame, targetInnings],
  );

  const [topBowlerRow] = await q(
    `SELECT data->>'bowler' AS name,
            COUNT(*) FILTER (WHERE (data->>'wicket')::boolean)::int AS wickets,
            SUM((data->>'runs')::int)::int AS runs,
            COUNT(*) FILTER (WHERE data->>'extra' IS NULL)::int AS legal_balls
     FROM balls
     WHERE match_id = $1 AND game = $2 AND (data->>'innings')::int = $3
     GROUP BY data->>'bowler'
     ORDER BY wickets DESC, runs ASC, name ASC
     LIMIT 1`,
    [matchId, targetGame, targetInnings],
  );

  const [biggestOverRow] = await q(
    `SELECT (data->>'over')::int AS over,
            SUM((data->>'runs')::int)::int AS runs,
            COUNT(*) FILTER (WHERE (data->>'wicket')::boolean)::int AS wickets
     FROM balls
     WHERE match_id = $1 AND game = $2 AND (data->>'innings')::int = $3
     GROUP BY (data->>'over')::int
     ORDER BY runs DESC, over ASC
     LIMIT 1`,
    [matchId, targetGame, targetInnings],
  );

  const completed =
    lastBall.score.wickets === 10 ||
    (lastBall.extra === null && lastBall.score.overs === '20.0') ||
    (lastBall.score.target !== null && lastBall.score.runs >= lastBall.score.target);

  const stats = {
    game: targetGame,
    innings: targetInnings,
    battingTeam: lastBall.score.battingTeam,
    runs: lastBall.score.runs,
    wickets: lastBall.score.wickets,
    overs: lastBall.score.overs,
    runRate: lastBall.score.runRate,
    target: lastBall.score.target,
    completed,
    fours: totals.fours,
    sixes: totals.sixes,
    wides: totals.wides,
    noballs: totals.noballs,
    topBatter: topBatterRow || null,
    topBowler: topBowlerRow
      ? {
          name: topBowlerRow.name,
          wickets: topBowlerRow.wickets,
          runs: topBowlerRow.runs,
          overs: fmtOvers(topBowlerRow.legal_balls),
        }
      : null,
    biggestOver: biggestOverRow || null,
  };

  const generated = await generateInningsSummary(stats, { useAi });
  const result = {
    empty: false,
    ...stats,
    summary: generated.summary,
    highlights: generated.highlights,
    source: generated.source,
    ballCount,
  };

  // Cache only if AI was used or completed template to avoid pinning stale templates when AI is ready.
  if (generated.source === 'groq' || completed) {
    summaryCache.set(cacheKey, result);
    if (summaryCache.size > MAX_CACHE_ENTRIES) {
      const oldest = summaryCache.keys().next().value;
      summaryCache.delete(oldest);
    }
  }
  return result;
}
