import { describeBall, formatOverBall, getBallBadge } from '../lib/ballFormat.js';

export default function BallFeed({ balls, status }) {
  return (
    <section
      id="ball-feed"
      tabIndex={-1}
      aria-labelledby="ball-feed-heading"
      className="scroll-mt-4 focus:outline-none"
    >
      <div className="mb-3 flex items-baseline justify-between gap-2">
        <h2 id="ball-feed-heading" className="text-lg font-semibold text-slate-900">
          Ball-by-ball feed
        </h2>
        <span className="text-xs text-slate-500">
          {balls.length > 0
            ? `Showing latest ${balls.length} ball${balls.length === 1 ? '' : 's'}`
            : 'Newest first'}
        </span>
      </div>

      {balls.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <p className="text-sm font-medium text-slate-700">
            {status === 'loading'
              ? 'Loading live match commentary...'
              : 'Waiting for the first ball...'}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Deliveries appear here automatically as soon as they are bowled.
          </p>
        </div>
      ) : (
        <ol className="space-y-2.5" aria-label="Recent deliveries">
          {balls.map((ball, index) => {
            const badge = getBallBadge(ball);
            const prev = index > 0 ? balls[index - 1] : null;
            const showDivider =
              prev !== null && (prev.game !== ball.game || prev.innings !== ball.innings);

            return (
              <li key={ball.seq}>
                {showDivider && (
                  <div className="my-4 flex items-center gap-3 text-xs font-semibold uppercase tracking-wider text-slate-500">
                    <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
                    <span>
                      Game {ball.game} · Innings {ball.innings}
                    </span>
                    <span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
                  </div>
                )}

                <article className="flex items-start gap-3.5 rounded-xl bg-white p-3.5 shadow-sm ring-1 ring-slate-200/80 transition sm:p-4">
                  <div className="flex shrink-0 flex-col items-center gap-1 pt-0.5">
                    <span className="w-12 text-center text-xs font-semibold tabular-nums text-slate-500">
                      {formatOverBall(ball)}
                    </span>
                    <span
                      className={`inline-flex h-9 min-w-9 items-center justify-center rounded-full px-2 text-sm font-bold ring-1 ${badge.className}`}
                      aria-label={badge.srLabel}
                    >
                      {badge.text}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium text-slate-900 sm:text-base">
                      {describeBall(ball)}
                    </p>
                    {ball.commentary ? (
                      <p className="mt-1.5 flex items-start gap-2 rounded-lg border-l-2 border-emerald-500 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 sm:text-sm">
                        <span
                          className={`mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                            ball.commentarySource === 'groq'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {ball.commentarySource === 'groq' ? 'AI' : 'Auto'}
                        </span>
                        <span className="min-w-0 break-words">{ball.commentary}</span>
                      </p>
                    ) : index === 0 ? (
                      <p className="mt-1.5 text-xs italic text-slate-500">
                        Generating commentary...
                      </p>
                    ) : null}
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                      <span className="tabular-nums font-medium text-slate-600">
                        {ball.score.runs}/{ball.score.wickets} ({ball.score.overs})
                      </span>
                      <span className="tabular-nums">Game {ball.game}</span>
                      <span className="tabular-nums">Seq #{ball.seq}</span>
                    </div>
                  </div>
                </article>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
