let provider = {
  score: () => ({
    innings: 1,
    battingTeam: 'Bengaluru Blazers',
    target: null,
    runs: 0,
    wickets: 0,
    overs: '0.0',
    runRate: 0,
  }),
  lastSeq: () => 0,
  currentGame: () => 1,
  nextOver: () => ({ game: 1, innings: 1, over: 1 }),
};

export function setMatchStateProvider(next) {
  provider = next;
}

export const getScore = () => provider.score();
export const getLastSeq = () => provider.lastSeq();
export const getCurrentGame = () => provider.currentGame();
export const getNextOver = () => provider.nextOver();
