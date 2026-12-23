import { getBallBadge } from '../lib/ballFormat.js';

const STATUS_META = {
  loading: {
    label: 'Connecting',
    dotClass: 'bg-slate-400 animate-pulse',
    pillClass: 'bg-slate-800 text-slate-200 ring-slate-700',
  },
  live: {
    label: 'LIVE',
    dotClass: 'bg-emerald-400 animate-pulse',
    pillClass: 'bg-emerald-950/90 text-emerald-300 ring-emerald-500/40',
  },
  reconnecting: {
    label: 'Reconnecting',
    dotClass: 'bg-amber-400 animate-pulse',
    pillClass: 'bg-amber-950/90 text-amber-200 ring-amber-500/40',
  },
  error: {
    label: 'Offline',
    dotClass: 'bg-red-400',
    pillClass: 'bg-red-950/90 text-red-200 ring-red-500/40',
  },
};

export default function Scoreboard({ match, score, status, lastSeq, thisOverBalls }) {
  const meta = STATUS_META[status] || STATUS_META.loading;
  const runsNeeded =
    score && score.target !== null ? Math.max(0, score.target - score.runs) : null;

  return (
    <section
      id="scoreboard"
      aria-label="Live scoreboard"
      className="scroll-mt-4 overflow-hidden rounded-2xl bg-slate-900 text-white shadow-lg ring-1 ring-white/10"
    >
      <div className="bg-gradient-to-br from-emerald-950 via-slate-900 to-slate-900 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              role="status"
              aria-live="polite"
              aria-atomic="true"
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold tracking-wide ring-1 ${meta.pillClass}`}
            >
              <span className={`h-2 w-2 rounded-full motion-reduce:animate-none ${meta.dotClass}`} aria-hidden="true" />
              {meta.label}
            </span>
            {score && (
              <span className="text-xs font-medium text-slate-300">
                Innings {score.innings}
              </span>
            )}
          </div>
          <span className="text-xs tabular-nums text-slate-400">
            Synced to ball #{lastSeq}
          </span>
        </div>

        <h2 className="mt-3 text-base font-medium text-slate-200 sm:text-lg">
          {match ? match.name : 'Loading match...'}
        </h2>

        {score ? (
          <div className="mt-4 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                {score.battingTeam}
              </p>
              <div className="mt-1 flex items-baseline gap-3">
                <p className="text-4xl font-bold tracking-tight tabular-nums sm:text-5xl">
                  {score.runs}
                  <span className="text-slate-400">/</span>
                  {score.wickets}
                </p>
                <p className="text-lg font-medium text-slate-300 tabular-nums sm:text-xl">
                  ({score.overs} ov)
                </p>
              </div>
            </div>

            <div className="flex gap-5 text-left sm:text-right">
              <div>
                <p className="text-xs uppercase tracking-wider text-slate-400">Run Rate</p>
                <p className="mt-0.5 text-xl font-semibold tabular-nums text-white">
                  {score.runRate.toFixed(2)}
                </p>
              </div>
              {score.target !== null && (
                <div>
                  <p className="text-xs uppercase tracking-wider text-slate-400">Target</p>
                  <p className="mt-0.5 text-xl font-semibold tabular-nums text-emerald-300">
                    {score.target}
                  </p>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="mt-4 h-16 w-48 animate-pulse motion-reduce:animate-none rounded-lg bg-slate-800/80" aria-hidden="true" />
        )}

        {runsNeeded !== null && (
          <p className="mt-3 text-sm font-medium text-emerald-200">
            {runsNeeded > 0
              ? `Need ${runsNeeded} more run${runsNeeded === 1 ? '' : 's'} to win`
              : 'Target reached!'}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-white/10 bg-slate-950/60 px-5 py-3 sm:px-6">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          This Over
        </span>
        {thisOverBalls.length > 0 ? (
          <ul className="flex flex-wrap items-center gap-2" aria-label="Deliveries in the current over">
            {thisOverBalls.map((ball) => {
              const badge = getBallBadge(ball);
              return (
                <li
                  key={ball.seq}
                  className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-xs font-bold ring-1 ${badge.className}`}
                  aria-label={badge.srLabel}
                  title={badge.srLabel}
                >
                  {badge.text}
                </li>
              );
            })}
          </ul>
        ) : (
          <span className="text-xs text-slate-400">Waiting for delivery...</span>
        )}
      </div>
    </section>
  );
}
