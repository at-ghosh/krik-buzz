const RANK_STYLES = {
  1: 'bg-amber-100 text-amber-900 ring-amber-300',
  2: 'bg-slate-200 text-slate-800 ring-slate-300',
  3: 'bg-orange-100 text-orange-900 ring-orange-300',
};

export default function Leaderboard({ rows, loading, error, currentUserId, onRefresh }) {
  return (
    <section
      id="leaderboard"
      aria-labelledby="leaderboard-heading"
      className="scroll-mt-4 rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="leaderboard-heading" className="text-base font-bold text-slate-900">
            Leaderboard
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Live · updates after every over
          </p>
        </div>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="min-h-8 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
        >
          {loading ? 'Updating...' : 'Refresh'}
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={onRefresh}
            className="shrink-0 font-semibold underline hover:text-red-950 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700"
          >
            Retry
          </button>
        </div>
      )}

      {loading && rows.length === 0 ? (
        <div className="mt-4 space-y-2" aria-label="Loading leaderboard">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-9 animate-pulse motion-reduce:animate-none rounded-lg bg-slate-100" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center">
          <p className="text-sm font-medium text-slate-700">No predictions yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Predict the next over to get on the board.
          </p>
        </div>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Match prediction leaderboard</caption>
            <thead>
              <tr className="border-b border-slate-100 text-xs font-semibold uppercase tracking-wider text-slate-500">
                <th scope="col" className="py-2 pr-2 w-12">
                  Rank
                </th>
                <th scope="col" className="py-2 pr-2">
                  Fan
                </th>
                <th scope="col" className="py-2 text-right w-16">
                  Pts
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row, index) => {
                const rank = index + 1;
                const isMe = currentUserId != null && row.userId === currentUserId;
                const rankClass =
                  RANK_STYLES[rank] || 'bg-slate-50 text-slate-600 ring-slate-200';
                return (
                  <tr
                    key={row.userId}
                    className={isMe ? 'bg-emerald-50/80' : undefined}
                  >
                    <td className="py-2.5 pr-2">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold tabular-nums ring-1 ${rankClass}`}
                      >
                        {rank}
                      </span>
                    </td>
                    <td className="py-2.5 pr-2 font-medium text-slate-900">
                      <span className="inline-block max-w-36 truncate align-bottom">{row.name}</span>
                      {isMe && (
                        <span className="ml-1.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
                          You
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 text-right font-bold tabular-nums text-slate-900">
                      {row.points}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
