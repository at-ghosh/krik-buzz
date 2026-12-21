export function getBallBadge(ball) {
  if (ball.wicket) {
    return {
      text: 'W',
      className: 'bg-red-600 text-white ring-red-700/20',
      srLabel: 'Wicket',
    };
  }
  if (ball.extra === 'wide') {
    return {
      text: 'WD',
      className: 'bg-amber-100 text-amber-900 ring-amber-400/40',
      srLabel: `Wide, ${ball.runs} run${ball.runs === 1 ? '' : 's'}`,
    };
  }
  if (ball.extra === 'noball') {
    return {
      text: 'NB',
      className: 'bg-amber-100 text-amber-900 ring-amber-400/40',
      srLabel: `No ball, ${ball.runs} run${ball.runs === 1 ? '' : 's'}`,
    };
  }
  if (ball.batterRuns === 6) {
    return {
      text: '6',
      className: 'bg-indigo-600 text-white ring-indigo-700/20',
      srLabel: 'Six runs',
    };
  }
  if (ball.batterRuns === 4) {
    return {
      text: '4',
      className: 'bg-emerald-600 text-white ring-emerald-700/20',
      srLabel: 'Four runs',
    };
  }
  if (ball.runs === 0) {
    return {
      text: '•',
      className: 'bg-slate-200 text-slate-600 ring-slate-300/60',
      srLabel: 'Dot ball, no run',
    };
  }
  return {
    text: String(ball.runs),
    className: 'bg-white text-slate-800 ring-slate-300',
    srLabel: `${ball.runs} run${ball.runs === 1 ? '' : 's'}`,
  };
}

export function describeBall(ball) {
  if (ball.wicket) {
    return `WICKET! ${ball.bowler} strikes — ${ball.batter} is out.`;
  }
  if (ball.extra === 'wide') {
    return `Wide ball by ${ball.bowler} (${ball.runs} run).`;
  }
  if (ball.extra === 'noball') {
    return `No ball by ${ball.bowler} (${ball.runs} run).`;
  }
  if (ball.batterRuns === 6) {
    return `SIX! ${ball.batter} sends ${ball.bowler} over the ropes.`;
  }
  if (ball.batterRuns === 4) {
    return `FOUR! ${ball.batter} finds the boundary off ${ball.bowler}.`;
  }
  if (ball.runs === 0) {
    return `No run. ${ball.bowler} to ${ball.batter}.`;
  }
  return `${ball.runs} run${ball.runs === 1 ? '' : 's'}. ${ball.batter} off ${ball.bowler}.`;
}

export function formatOverBall(ball) {
  const base = `${ball.over}.${ball.ball}`;
  if (ball.extra === 'wide') return `${base} WD`;
  if (ball.extra === 'noball') return `${base} NB`;
  return base;
}

export function getBallAnnouncement(ball) {
  if (!ball) return '';
  const badge = getBallBadge(ball);
  return `Ball ${formatOverBall(ball)}, ${badge.srLabel}. Score ${ball.score.runs} for ${ball.score.wickets} in ${ball.score.overs} overs.`;
}
