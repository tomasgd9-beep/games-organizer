import type { HistoryGame, PlayerId } from "./index";

const pairKey = (a: PlayerId, b: PlayerId) => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** Quality metrics for a sequence of games — used by the benchmark gate and for tuning. */
export function rotationMetrics(games: HistoryGame[], ids: PlayerId[]) {
  const played = new Map(ids.map((i) => [i, 0]));
  const rest = new Map(ids.map((i) => [i, 0]));
  const partner = new Map<string, number>();
  const opp = new Map<string, number>();
  const quad = new Map<string, number>();
  const coRest = new Map<string, number>();
  const last = new Map<PlayerId, PlayerId[]>();
  const overlaps: number[] = [];
  let maxRestStreak = 0;

  for (const g of games) {
    const players = [...g.team1, ...g.team2];
    const P = new Set(players);
    for (const id of ids) {
      if (P.has(id)) {
        played.set(id, played.get(id)! + 1);
        rest.set(id, 0);
      } else {
        rest.set(id, rest.get(id)! + 1);
        maxRestStreak = Math.max(maxRestStreak, rest.get(id)!);
      }
    }
    for (const t of [g.team1, g.team2]) if (t.length === 2) partner.set(pairKey(t[0], t[1]), (partner.get(pairKey(t[0], t[1])) ?? 0) + 1);
    for (const a of g.team1) for (const b of g.team2) opp.set(pairKey(a, b), (opp.get(pairKey(a, b)) ?? 0) + 1);
    const q = [...players].sort().join(",");
    quad.set(q, (quad.get(q) ?? 0) + 1);
    const resting = ids.filter((i) => !P.has(i));
    for (let i = 0; i < resting.length; i++)
      for (let j = i + 1; j < resting.length; j++) coRest.set(pairKey(resting[i], resting[j]), (coRest.get(pairKey(resting[i], resting[j])) ?? 0) + 1);
    for (const p of players) {
      const others = players.filter((x) => x !== p);
      const prev = last.get(p);
      if (prev) overlaps.push(others.filter((o) => prev.includes(o)).length);
      last.set(p, others);
    }
  }
  const counts = [...played.values()];
  const pairs = (ids.length * (ids.length - 1)) / 2;
  return {
    games: games.length,
    gamesSpread: Math.max(...counts) - Math.min(...counts),
    maxRestStreak,
    partnersUsed: partner.size,
    pairs,
    maxPartnerRepeat: Math.max(0, ...partner.values()),
    sameFourMax: Math.max(0, ...quad.values()),
    oppMin: opp.size < pairs ? 0 : Math.min(...opp.values()),
    oppMax: Math.max(0, ...opp.values()),
    restPairsUsed: coRest.size,
    restPairMax: Math.max(0, ...coRest.values()),
    pctFeelsSame: overlaps.length ? (100 * overlaps.filter((x) => x >= 2).length) / overlaps.length : 0,
    pctIdentical: overlaps.length ? (100 * overlaps.filter((x) => x === 3).length) / overlaps.length : 0,
  };
}
