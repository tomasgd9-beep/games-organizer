/**
 * Rolling scheduler — plans the next few games from what has actually happened.
 *
 * Pure module: no DB, no UI. Deterministic for a given input (seeded tie-breaks),
 * so every device computes the same forecast.
 *
 * Fairness priorities (in order): fair share of games since (re)joining → no repeated
 * sitting out → "freshness" (few of the same people as your own last game) →
 * new partners → new opponents (per person) → resting with different people →
 * not playing too many in a row.
 */

export type PlayerId = string;
export type Format = "doubles" | "singles";

export interface HistoryGame {
  team1: PlayerId[];
  team2: PlayerId[];
  /** Who was in the rotation for this game (playing or resting). Drives fair share. */
  available: PlayerId[];
}

export interface Weights {
  share: number;
  restStreak: number;
  fresh: number;
  freshPrev: number;
  partner: number;
  quad: number;
  opponent: number;
  coRest: number;
  playStreak: number;
  arrival: number;
  /** Sharing a court (any side) with someone you've already played with or against. */
  meet: number;
  /** Hard fairness: never rest someone more than this many games behind anyone playing (0 = off). */
  fairSlack: number;
  /** Bonus for keeping a game that was already shown as upcoming. */
  stick: number;
  /** Exact same teams as an earlier game. */
  lineup: number;
}

export const DEFAULT_WEIGHTS: Weights = {
  share: 1000,
  restStreak: 1500,
  fresh: 200,
  freshPrev: 80,
  partner: 150,
  quad: 120,
  opponent: 25,
  coRest: 30,
  playStreak: 15,
  arrival: 40,
  meet: 200,
  fairSlack: 0.75,
  stick: 400,
  lineup: 300,
};

export interface StepPins {
  mustPlay?: PlayerId[];
  mustRest?: PlayerId[];
  /** Lineup keys (see lineupKey) the group rejected. */
  avoid?: string[];
  /** A fixed lineup for this step (custom / edited game). */
  locked?: { team1: PlayerId[]; team2: PlayerId[] };
  /** Fixed pairs involving these players are split for this step only (e.g. one of them skipped). */
  splitPairs?: PlayerId[];
  /** Lineup key shown earlier for this slot: kept if still good, so the upcoming games don't reshuffle on their own. */
  prefer?: string;
}

export interface PlanInput {
  history: HistoryGame[];
  /** Players in the rotation now (active and not waiting in line). */
  available: PlayerId[];
  /** Newcomers waiting in line: player -> people who must play first. */
  waitFor?: Record<PlayerId, PlayerId[]>;
  /** History index from which each player's fair share counts (their latest join). */
  activeFrom?: Record<PlayerId, number>;
  /** Lower = arrived earlier. Used only as a tie-break. */
  arrivalRank?: Record<PlayerId, number>;
  /** Players who can't be in the first planned game (e.g. on another court). */
  busy?: PlayerId[];
  /** Pins per planned step (index 0 = next game). */
  pins?: StepPins[];
  format?: Format;
  /** Pairs who always play together on the same side (when both are available). */
  fixedPairs?: [PlayerId, PlayerId][];
  /** Games-per-person limit: people who reached it rest unless needed to fill a game; planning stops when everyone has. */
  cap?: number;
  depth?: number;
  beam?: number;
  weights?: Partial<Weights>;
  seed?: string;
}

export interface PlannedGame {
  team1: PlayerId[];
  team2: PlayerId[];
  /** Rotation for this game (playing + resting). */
  available: PlayerId[];
  resting: PlayerId[];
}

// ─── helpers ────────────────────────────────────────────────────────────────

const pairKey = (a: PlayerId, b: PlayerId) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function lineupKey(team1: PlayerId[], team2: PlayerId[]): string {
  const t1 = [...team1].sort().join(",");
  const t2 = [...team2].sort().join(",");
  return t1 < t2 ? `${t1}/${t2}` : `${t2}/${t1}`;
}

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rng(seed: number) {
  let s = seed || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

// ─── state ──────────────────────────────────────────────────────────────────

interface Hit {
  n: number;
  last: number;
}

interface State {
  seq: number;
  played: Map<PlayerId, number>;
  /** All games ever played in the session (not reset on rejoin). */
  total: Map<PlayerId, number>;
  expected: Map<PlayerId, number>;
  restStreak: Map<PlayerId, number>;
  playStreak: Map<PlayerId, number>;
  /** Co-players in each player's last two games (newest first). */
  recent: Map<PlayerId, Set<PlayerId>[]>;
  partner: Map<string, Hit>;
  opp: Map<string, Hit>;
  coRest: Map<string, Hit>;
  quad: Map<string, Hit>;
  court: Map<string, Hit>;
  lineup: Map<string, Hit>;
  /** Who has played since a given index — used for waiting lines. */
  playedSince: Map<PlayerId, number>; // last seq played
}

function emptyState(): State {
  return {
    seq: 0,
    played: new Map(),
    total: new Map(),
    expected: new Map(),
    restStreak: new Map(),
    playStreak: new Map(),
    recent: new Map(),
    partner: new Map(),
    opp: new Map(),
    coRest: new Map(),
    quad: new Map(),
    court: new Map(),
    lineup: new Map(),
    playedSince: new Map(),
  };
}

function cloneState(s: State): State {
  return {
    seq: s.seq,
    played: new Map(s.played),
    total: new Map(s.total),
    expected: new Map(s.expected),
    restStreak: new Map(s.restStreak),
    playStreak: new Map(s.playStreak),
    recent: new Map(s.recent),
    partner: new Map(s.partner),
    opp: new Map(s.opp),
    coRest: new Map(s.coRest),
    quad: new Map(s.quad),
    court: new Map(s.court),
    lineup: new Map(s.lineup),
    playedSince: new Map(s.playedSince),
  };
}

function bump(map: Map<string, Hit>, key: string, seq: number) {
  const v = map.get(key);
  map.set(key, { n: (v?.n ?? 0) + 1, last: seq });
}

function applyGame(st: State, g: HistoryGame, activeFrom: Record<PlayerId, number>) {
  const seq = st.seq;
  const players = [...g.team1, ...g.team2];
  const playing = new Set(players);
  const pool = Array.from(new Set([...g.available, ...players]));
  const counted = pool.filter((id) => (activeFrom[id] ?? 0) <= seq);
  const share = players.length / Math.max(counted.length, players.length);
  for (const id of counted) {
    st.expected.set(id, (st.expected.get(id) ?? 0) + share);
    if (playing.has(id)) {
      st.played.set(id, (st.played.get(id) ?? 0) + 1);
      st.restStreak.set(id, 0);
      st.playStreak.set(id, (st.playStreak.get(id) ?? 0) + 1);
    } else {
      st.restStreak.set(id, (st.restStreak.get(id) ?? 0) + 1);
      st.playStreak.set(id, 0);
    }
  }
  for (const id of players) {
    st.total.set(id, (st.total.get(id) ?? 0) + 1);
    st.playedSince.set(id, seq);
    const others = new Set(players.filter((x) => x !== id));
    const prev = st.recent.get(id) ?? [];
    st.recent.set(id, [others, prev[0]].filter(Boolean) as Set<PlayerId>[]);
  }
  for (const t of [g.team1, g.team2]) if (t.length === 2) bump(st.partner, pairKey(t[0], t[1]), seq);
  for (const a of g.team1) for (const b of g.team2) bump(st.opp, pairKey(a, b), seq);
  const resting = counted.filter((id) => !playing.has(id));
  for (let i = 0; i < resting.length; i++)
    for (let j = i + 1; j < resting.length; j++) bump(st.coRest, pairKey(resting[i], resting[j]), seq);
  for (let i = 0; i < players.length; i++)
    for (let j = i + 1; j < players.length; j++) bump(st.court, pairKey(players[i], players[j]), seq);
  bump(st.lineup, lineupKey(g.team1, g.team2), seq);
  if (players.length >= 4) bump(st.quad, [...players].sort().join(","), seq);
  st.seq++;
}

export function buildState(history: HistoryGame[], activeFrom: Record<PlayerId, number> = {}): State {
  const st = emptyState();
  for (const g of history) applyGame(st, g, activeFrom);
  return st;
}

// ─── cost ───────────────────────────────────────────────────────────────────

function repeatCost(map: Map<string, Hit>, key: string, now: number, halfLife = 6): number {
  const v = map.get(key);
  if (!v) return 0;
  return v.n * v.n + 3 * Math.pow(0.5, (now - v.last - 1) / halfLife);
}

interface Candidate {
  team1: PlayerId[];
  team2: PlayerId[];
  players: PlayerId[];
}

function gameCost(
  g: Candidate,
  pool: PlayerId[],
  st: State,
  W: Weights,
  rank: Record<PlayerId, number>,
  activeFrom: Record<PlayerId, number>,
  fixed: Set<string>,
): number {
  const now = st.seq;
  const playing = new Set(g.players);
  const resting = pool.filter((id) => !playing.has(id));
  const def = (id: PlayerId) => (st.expected.get(id) ?? 0) - (st.played.get(id) ?? 0);
  const streak = (id: PlayerId) => ((activeFrom[id] ?? 0) <= now ? st.restStreak.get(id) ?? 0 : 0);
  let c = 0;

  for (const r of resting) {
    const dr = def(r);
    for (const p of g.players) c += W.share * Math.max(0, dr - def(p) - 0.25);
    const s = streak(r);
    c += W.restStreak * s * s;
    // Before anyone has had a turn, the first people to arrive play first.
    if ((st.expected.get(r) ?? 0) === 0 && (st.played.get(r) ?? 0) === 0) c += W.arrival * Math.max(0, 50 - (rank[r] ?? 50));
  }
  for (const p of g.players) c += W.playStreak * Math.max(0, (st.playStreak.get(p) ?? 0) - 1);
  for (const t of [g.team1, g.team2])
    if (t.length === 2 && !fixed.has(pairKey(t[0], t[1]))) c += W.partner * repeatCost(st.partner, pairKey(t[0], t[1]), now);
  for (const a of g.team1) for (const b of g.team2) c += W.opponent * repeatCost(st.opp, pairKey(a, b), now);
  for (let i = 0; i < resting.length; i++)
    for (let j = i + 1; j < resting.length; j++)
      c += W.coRest * repeatCost(st.coRest, pairKey(resting[i], resting[j]), now, 3);
  if (W.meet)
    for (let i = 0; i < g.players.length; i++)
      for (let j = i + 1; j < g.players.length; j++) c += W.meet * (st.court.get(pairKey(g.players[i], g.players[j]))?.n ?? 0) ** 2;
  if (W.lineup) c += W.lineup * (st.lineup.get(lineupKey(g.team1, g.team2))?.n ?? 0) ** 2;
  if (g.players.length >= 4) c += W.quad * repeatCost(st.quad, [...g.players].sort().join(","), now);
  for (const p of g.players) {
    const rec = st.recent.get(p);
    if (!rec) continue;
    const others = g.players.filter((x) => x !== p);
    const ov0 = rec[0] ? others.filter((o) => rec[0].has(o)).length : 0;
    const ov1 = rec[1] ? others.filter((o) => rec[1].has(o)).length : 0;
    c += W.fresh * ov0 * ov0 + W.freshPrev * ov1 * ov1;
  }
  return c;
}

// ─── candidates ─────────────────────────────────────────────────────────────

function* combos<T>(arr: T[], k: number, start = 0, cur: T[] = []): Generator<T[]> {
  if (cur.length === k) {
    yield [...cur];
    return;
  }
  for (let i = start; i <= arr.length - (k - cur.length); i++) {
    cur.push(arr[i]);
    yield* combos(arr, k, i + 1, cur);
    cur.pop();
  }
}

function candidates(pool: PlayerId[], format: Format, pins: StepPins): Candidate[] {
  if (pins.locked) {
    const { team1, team2 } = pins.locked;
    return [{ team1, team2, players: [...team1, ...team2] }];
  }
  const size = format === "singles" ? 2 : 4;
  if (pool.length < size) {
    // Not enough for a full game: best effort odd shape (e.g. 3 → 2v1, 2 → 1v1).
    if (pool.length >= 3 && format === "doubles") return [{ team1: pool.slice(0, 2), team2: pool.slice(2, 3), players: pool.slice(0, 3) }];
    if (pool.length >= 2) return [{ team1: [pool[0]], team2: [pool[1]], players: pool.slice(0, 2) }];
    return [];
  }
  const must = (pins.mustPlay ?? []).filter((id) => pool.includes(id)).slice(0, size);
  const rest = new Set(pins.mustRest ?? []);
  const avoid = new Set(pins.avoid ?? []);
  const free = pool.filter((id) => !must.includes(id) && !rest.has(id));
  const fill = size - must.length;
  const out: Candidate[] = [];
  const sources = free.length >= fill ? free : pool.filter((id) => !must.includes(id)); // relax mustRest if impossible
  for (const extra of combos(sources, fill)) {
    const four = [...must, ...extra];
    if (size === 2) {
      out.push({ team1: [four[0]], team2: [four[1]], players: four });
      continue;
    }
    const [a, b, c, d] = four;
    for (const [t1, t2] of [
      [[a, b], [c, d]],
      [[a, c], [b, d]],
      [[a, d], [b, c]],
    ] as [PlayerId[], PlayerId[]][]) {
      if (avoid.has(lineupKey(t1, t2))) continue;
      out.push({ team1: t1, team2: t2, players: four });
    }
  }
  return out;
}

/** Fixed partners: both or neither play, and always on the same side. */
function respectsPairs(g: Candidate, pairs: [PlayerId, PlayerId][], pool: PlayerId[]): boolean {
  for (const [a, b] of pairs) {
    if (!pool.includes(a) || !pool.includes(b)) continue;
    const ia = g.players.includes(a);
    const ib = g.players.includes(b);
    if (ia !== ib) return false;
    if (ia && g.team1.includes(a) !== g.team1.includes(b)) return false;
  }
  return true;
}

/** For large groups, only consider the players most due to play (keeps search fast). */
function shortlist(pool: PlayerId[], st: State, size: number, pins: StepPins, rank: Record<PlayerId, number>): PlayerId[] {
  const limit = size === 4 ? 10 : 8;
  if (pool.length <= limit) return pool;
  const must = new Set(pins.mustPlay ?? []);
  const def = (id: PlayerId) => (st.expected.get(id) ?? 0) - (st.played.get(id) ?? 0);
  return [...pool]
    .sort(
      (a, b) =>
        Number(must.has(b)) - Number(must.has(a)) ||
        def(b) - def(a) ||
        (st.restStreak.get(b) ?? 0) - (st.restStreak.get(a) ?? 0) ||
        (rank[a] ?? 0) - (rank[b] ?? 0),
    )
    .slice(0, limit);
}

function withPartners(list: PlayerId[], pool: PlayerId[], pairs: [PlayerId, PlayerId][]): PlayerId[] {
  const out = new Set(list);
  for (const [a, b] of pairs) {
    if (out.has(a) && pool.includes(b)) out.add(b);
    if (out.has(b) && pool.includes(a)) out.add(a);
  }
  return [...out];
}

// ─── planning ───────────────────────────────────────────────────────────────

interface Node {
  games: PlannedGame[];
  state: State;
  cost: number;
  waitFor: Record<PlayerId, PlayerId[]>;
  /** Newcomers whose line just cleared: they play next. */
  due: PlayerId[];
}

function eligibleNow(available: PlayerId[], waitFor: Record<PlayerId, PlayerId[]>): PlayerId[] {
  return available.filter((id) => !(waitFor[id]?.length));
}

function advanceWait(waitFor: Record<PlayerId, PlayerId[]>, played: PlayerId[]): Record<PlayerId, PlayerId[]> {
  const out: Record<PlayerId, PlayerId[]> = {};
  for (const [id, list] of Object.entries(waitFor)) out[id] = list.filter((x) => !played.includes(x));
  return out;
}

/** Plan the next `depth` games. Returns [] when fewer than 2 players are available. */
export function planNext(input: PlanInput): PlannedGame[] {
  const W: Weights = { ...DEFAULT_WEIGHTS, ...(input.weights ?? {}) };
  const format: Format = input.format ?? "doubles";
  const depth = input.depth ?? 3;
  const activeFrom = input.activeFrom ?? {};
  const rank = input.arrivalRank ?? {};
  const pinsAt = (d: number) => input.pins?.[d] ?? {};
  const rand = rng(hashSeed(`${input.seed ?? "s"}:${input.history.length}`));

  const base = buildState(input.history, activeFrom);
  const waitAll = input.waitFor ?? {};
  // Waiting lines only matter for people who are still in line.
  const avail = input.available;
  const pairs = (input.fixedPairs ?? []).filter(([a, b]) => a !== b);
  const fixedSet = new Set(pairs.map(([a, b]) => pairKey(a, b)));
  const size = format === "singles" ? 2 : 4;
  /** With a games-per-person limit: who can still be picked (topped up with the fewest-games people if short). */
  const capPool = (rot: PlayerId[], st: State): PlayerId[] | null => {
    if (!input.cap) return rot;
    const under = rot.filter((id) => (st.total.get(id) ?? 0) < input.cap!);
    if (under.length === 0) return null; // everyone reached the limit
    if (under.length >= size) return under;
    const fillers = rot
      .filter((id) => !under.includes(id))
      .sort((a, b) => (st.total.get(a) ?? 0) - (st.total.get(b) ?? 0) || (rank[a] ?? 0) - (rank[b] ?? 0));
    return [...under, ...fillers.slice(0, size - under.length)];
  };

  let beamWidth = input.beam ?? 24;
  let frontier: Node[] = [{ games: [], state: base, cost: 0, waitFor: waitAll, due: [] }];

  for (let d = 0; d < depth; d++) {
    const next: Node[] = [];
    const stepPins = pinsAt(d);
    for (const node of frontier) {
      const pins: StepPins = node.due.length
        ? { ...stepPins, mustPlay: Array.from(new Set([...(stepPins.mustPlay ?? []), ...node.due])) }
        : stepPins;
      const capped = capPool(eligibleNow(avail, node.waitFor), node.state);
      if (!capped) continue; // limit reached on this path
      const rotation = capped;
      const pool = d === 0 && input.busy?.length ? rotation.filter((id) => !input.busy!.includes(id)) : rotation;
      const stepPairs = stepPins.splitPairs?.length ? pairs.filter(([a, b]) => !stepPins.splitPairs!.includes(a) && !stepPins.splitPairs!.includes(b)) : pairs;
      const searchPool = pins.locked ? pool : withPartners(shortlist(pool, node.state, size, pins, rank), pool, stepPairs);
      let cands = candidates(searchPool, format, pins);
      if (stepPairs.length && !pins.locked) {
        const ok = cands.filter((g) => respectsPairs(g, stepPairs, pool));
        if (ok.length) cands = ok;
      }
      if (W.fairSlack > 0 && !pins.locked && cands.length > 1) {
        const st0 = node.state;
        const def = (id: PlayerId) => (st0.expected.get(id) ?? 0) - (st0.played.get(id) ?? 0);
        const fair = cands.filter((g) => {
          const minPlay = Math.min(...g.players.map(def));
          return rotation.every((r) => g.players.includes(r) || def(r) - minPlay <= W.fairSlack);
        });
        if (fair.length) cands = fair;
      }
      if (cands.length === 0) continue;
      if (cands.length > 1500) beamWidth = Math.min(beamWidth, 8);
      const scored = cands
        .map((g) => ({
          g,
          c:
            gameCost(g, rotation, node.state, W, rank, activeFrom, fixedSet) -
            (stepPins.prefer && lineupKey(g.team1, g.team2) === stepPins.prefer ? W.stick : 0) +
            rand() * 1e-3,
        }))
        .sort((x, y) => x.c - y.c)
        .slice(0, beamWidth);
      for (const { g, c } of scored) {
        const st = cloneState(node.state);
        const hg: HistoryGame = { team1: g.team1, team2: g.team2, available: rotation };
        applyGame(st, hg, activeFrom);
        next.push({
          games: [
            ...node.games,
            { team1: g.team1, team2: g.team2, available: rotation, resting: rotation.filter((id) => !g.players.includes(id)) },
          ],
          state: st,
          cost: node.cost + c * (d === 0 ? 1 : 0.8),
          waitFor: advanceWait(node.waitFor, g.players),
          due: [
            ...node.due.filter((id) => !g.players.includes(id)),
            ...Object.entries(advanceWait(node.waitFor, g.players))
              .filter(([id, list]) => list.length === 0 && (node.waitFor[id]?.length ?? 0) > 0 && !g.players.includes(id))
              .map(([id]) => id),
          ],
        });
      }
    }
    if (next.length === 0) break;
    next.sort((x, y) => x.cost - y.cost);
    frontier = next.slice(0, beamWidth);
  }
  return frontier[0]?.games ?? [];
}
