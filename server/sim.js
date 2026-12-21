import { q } from './db.js';

const TEAMS = [
  { name: 'Bengaluru Blazers', players: ['Arjun','Kabir','Rohan','Vivek','Imran','Dev','Sameer','Nikhil','Farhan','Yash','Manav'] },
  { name: 'Kolkata Kings', players: ['Sourav','Anik','Rahul','Joy','Tanmoy','Aditya','Ritwik','Sayan','Pritam','Abir','Neel'] },
];
let seq = 0, game = 1, s;

const newInnings = (innings, target = null) => ({
  innings, target, runs: 0, wickets: 0, legal: 0, striker: 0, other: 1, next: 2,
  overRuns: 0, started: false,
});

export const score = () => ({
  innings: s.innings, battingTeam: TEAMS[s.innings - 1].name, target: s.target,
  runs: s.runs, wickets: s.wickets,
  overs: `${Math.floor(s.legal / 6)}.${s.legal % 6}`,
  runRate: s.legal ? Number((s.runs * 6 / s.legal).toFixed(2)) : 0,
});
export const lastSeq = () => seq;
export const currentGame = () => game;

// The only over fans may predict right now: the next one that has not started.
export function nextOver() {
  const over = Math.floor(s.legal / 6) + 1 + (s.started ? 1 : 0);
  if (over <= 20) return { game, innings: s.innings, over };
  return s.innings === 1 ? { game, innings: 2, over: 1 } : { game: game + 1, innings: 1, over: 1 };
}

function outcome() {
  const r = Math.random() * 100;
  if (r < 4) return { extra: r < 3 ? 'wide' : 'noball', runs: 1, batterRuns: 0, wicket: false };
  if (r < 9) return { extra: null, runs: 0, batterRuns: 0, wicket: true };
  const runs = r < 42 ? 0 : r < 70 ? 1 : r < 80 ? 2 : r < 82 ? 3 : r < 93 ? 4 : 6;
  return { extra: null, runs, batterRuns: runs, wicket: false };
}

async function scoreOver(g, innings, over, runs) {
  const actual = runs <= 5 ? 1 : runs <= 10 ? 2 : 3;
  await q(`UPDATE predictions SET points =
      CASE abs(array_position(ARRAY['0-5','6-10','11+'], bucket) - $1::int)
      WHEN 0 THEN 10 WHEN 1 THEN 3 ELSE 0 END
    WHERE match_id='demo' AND game=$2 AND innings=$3 AND over_no=$4`,
    [actual, g, innings, over]);
}

async function bowl(publish) {
  s.started = true; // locks this over before any await
  const g = game;
  const o = outcome();
  const batting = TEAMS[s.innings - 1], bowling = TEAMS[2 - s.innings];
  const over = Math.floor(s.legal / 6) + 1;
  const n = { ...s };
  n.runs += o.runs; n.overRuns += o.runs;
  if (!o.extra) n.legal++;
  if (o.wicket) { n.wickets++; n.striker = n.next++; }
  if (o.batterRuns % 2) [n.striker, n.other] = [n.other, n.striker];
  const overDone = !o.extra && n.legal % 6 === 0;
  if (overDone) [n.striker, n.other] = [n.other, n.striker];
  const inningsDone = n.wickets === 10 || n.legal === 120 || (n.target && n.runs >= n.target);

  const before = s;
  s = n;
  const ball = {
    type: 'ball', seq: seq + 1, matchId: 'demo', game: g, innings: before.innings, over,
    ball: before.legal % 6 + 1, batter: batting.players[before.striker],
    bowler: bowling.players[10 - ((over - 1) % 5)], ...o, score: score(),
  };
  s = before; // apply only after the ball is safely stored
  await q('INSERT INTO balls VALUES ($1,$2,$3,$4)', ['demo', ball.seq, g, ball]);
  seq = ball.seq;
  const overRuns = n.overRuns;
  if (overDone || inningsDone) {
    n.overRuns = 0;
    n.started = false;
  }
  if (inningsDone) {
    if (before.innings === 1) {
      s = newInnings(2, n.runs + 1);
    } else {
      s = newInnings(1);
      game++; // advance synchronously before any await so new predictions use the new game
    }
  } else {
    s = n;
  }
  publish(ball);

  if (overDone || inningsDone) {
    await scoreOver(g, before.innings, over, overRuns);
  }
}

export async function startSim(publish) {
  const [row] = await q(`SELECT COALESCE(MAX(seq),0) AS seq, COALESCE(MAX(game),0) AS game FROM balls WHERE match_id='demo'`);
  seq = row.seq; game = row.game + 1; // a restart begins a new game, seq keeps rising
  s = newInnings(1);
  let queue = Promise.resolve(); // one ball at a time
  const step = () => (queue = queue.then(() => bowl(publish)).catch(console.error));
  const loop = async () => { await step(); setTimeout(loop, 2000); };
  loop();
  return step;
}
