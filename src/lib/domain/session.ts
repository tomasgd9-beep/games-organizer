/**
 * Pure session rules shared by server and client: how a session's stored facts turn into
 * a scheduler input, a forecast, player statuses and standings. No DB, no React.
 */
import { lineupKey, planNext, type PlanInput, type PlannedGame, type StepPins } from "@/lib/scheduler";

export type GameStatus = "playing" | "done" | "void";
export type Result = "team1" | "team2" | "draw";

export interface SessionInfo {
  id: string;
  code: string;
  name: string;
  preset: string;
  format: "doubles" | "singles";
  courts: number;
  scoring: { win: number; draw: number; loss: number };
  nextOverride: { team1: string[]; team2: string[] } | null;
  avoid: string[];
  fixedPairs: [string, string][];
  gameLimit: { type: "perPlayer" | "total"; n: number } | null;
  version: number;
  createdAt: string;
}

export interface SessionPlayer {
  id: string;
  name: string;
  status: "active" | "paused" | "left";
  arrivalRank: number;
  joinedSeq: number;
  waitFor: string[];
  skipNext: boolean;
  playNext: boolean;
}

export interface Game {
  id: string;
  seq: number;
  court: number;
  status: GameStatus;
  origin: "auto" | "custom";
  team1: string[];
  team2: string[];
  available: string[];
  score1: number | null;
  score2: number | null;
  result: Result | null;
  startedAt: string;
  finishedAt: string | null;
}

export interface ForecastGame {
  team1: string[];
  team2: string[];
  resting: string[];
}

export interface SessionView {
  session: SessionInfo;
  players: SessionPlayer[];
  games: Game[];
  forecast: { version: number; games: ForecastGame[]; baseline?: ForecastGame[] } | null;
}

// ─── derived facts ──────────────────────────────────────────────────────────

export const gamePlayers = (g: { team1: string[]; team2: string[] }) => [...g.team1, ...g.team2];

export function liveGames(v: SessionView): Game[] {
  return v.games.filter((g) => g.status !== "void").sort((a, b) => a.seq - b.seq);
}

export function playingGames(v: SessionView): Game[] {
  return v.games.filter((g) => g.status === "playing");
}

export function onCourt(v: SessionView): Set<string> {
  return new Set(playingGames(v).flatMap(gamePlayers));
}

export function activePlayers(v: SessionView): SessionPlayer[] {
  return v.players.filter((p) => p.status === "active").sort((a, b) => a.arrivalRank - b.arrivalRank);
}

/** Everyone still in the session, including people on a pause. */
export function presentPlayers(v: SessionView): SessionPlayer[] {
  return v.players.filter((p) => p.status !== "left").sort((a, b) => a.arrivalRank - b.arrivalRank);
}

export function gamesPlayed(v: SessionView, id: string): number {
  return v.games.filter((g) => g.status !== "void" && gamePlayers(g).includes(id)).length;
}

/** Fixed pairs where both people are currently in the rotation. */
export function activePairs(v: SessionView): [string, string][] {
  const ids = new Set(activePlayers(v).map((p) => p.id));
  return v.session.fixedPairs.filter(([a, b]) => ids.has(a) && ids.has(b));
}

export function partnerOf(v: SessionView, id: string): string | null {
  const pair = v.session.fixedPairs.find(([a, b]) => a === id || b === id);
  return pair ? (pair[0] === id ? pair[1] : pair[0]) : null;
}

export interface LimitStatus {
  type: "perPlayer" | "total";
  n: number;
  /** Games still to play (total) or people still below the limit (perPlayer). */
  remaining: number;
  complete: boolean;
}

export function limitStatus(v: SessionView): LimitStatus | null {
  const l = v.session.gameLimit;
  if (!l) return null;
  if (l.type === "total") {
    const remaining = Math.max(0, l.n - liveGames(v).length);
    return { ...l, remaining, complete: remaining === 0 && playingGames(v).length === 0 };
  }
  const below = activePlayers(v).filter((p) => gamesPlayed(v, p.id) < l.n).length;
  return { ...l, remaining: below, complete: below === 0 && playingGames(v).length === 0 };
}

/** Active players still waiting in line (back-of-line arrivals). */
export function inLine(v: SessionView): SessionPlayer[] {
  const active = new Set(activePlayers(v).map((p) => p.id));
  return activePlayers(v).filter((p) => p.waitFor.some((id) => active.has(id)));
}

/** Players in the rotation right now (could be picked for the next game). */
export function rotation(v: SessionView): string[] {
  const line = new Set(inLine(v).map((p) => p.id));
  return activePlayers(v)
    .filter((p) => !line.has(p.id))
    .map((p) => p.id);
}

export function courtsFull(v: SessionView): boolean {
  return playingGames(v).length >= Math.max(1, v.session.courts);
}

// ─── scheduler input ────────────────────────────────────────────────────────

export interface PlanOptions {
  /** Games shown as upcoming before this change, in order — kept when still good. */
  previous?: { team1: string[]; team2: string[] }[];
  /** Include people's requests (skip / put me in / custom next game). False = "what would have happened". */
  withRequests?: boolean;
  depth?: number;
}

export function buildPlanInput(v: SessionView, opts: PlanOptions = {}): PlanInput {
  const withRequests = opts.withRequests ?? true;
  const active = activePlayers(v);
  const activeIds = new Set(active.map((p) => p.id));
  const history = liveGames(v).map((g) => ({ team1: g.team1, team2: g.team2, available: g.available }));
  const waitFor: Record<string, string[]> = {};
  for (const p of active) {
    const list = p.waitFor.filter((id) => activeIds.has(id));
    if (list.length) waitFor[p.id] = list;
  }
  const busy = courtsFull(v) ? [] : [...onCourt(v)];
  const pins: StepPins[] = [{ avoid: v.session.avoid }, {}];
  if (withRequests) {
    const skip = active.filter((p) => p.skipNext).map((p) => p.id);
    const play = active.filter((p) => p.playNext && !p.skipNext).map((p) => p.id);
    pins[0] = {
      avoid: v.session.avoid,
      mustRest: skip,
      mustPlay: play,
      locked: v.session.nextOverride ?? undefined,
      splitPairs: skip, // skipping one of a fixed pair splits them for that game only
    };
    pins[1] = { mustPlay: skip }; // skipped now → first in the game after
  }
  (opts.previous ?? []).slice(0, 3).forEach((g, i) => {
    pins[i] = { ...(pins[i] ?? {}), prefer: lineupKey(g.team1, g.team2) };
  });
  return {
    history,
    available: active.map((p) => p.id),
    waitFor,
    activeFrom: Object.fromEntries(active.map((p) => [p.id, p.joinedSeq])),
    arrivalRank: Object.fromEntries(v.players.map((p) => [p.id, p.arrivalRank])),
    busy,
    pins,
    format: v.session.format,
    fixedPairs: activePairs(v),
    cap: v.session.gameLimit?.type === "perPlayer" ? v.session.gameLimit.n : undefined,
    depth: Math.min(
      opts.depth ?? 3,
      v.session.gameLimit?.type === "total" ? Math.max(0, v.session.gameLimit.n - liveGames(v).length) : 99,
    ),
    seed: v.session.id,
  };
}

export function computeForecast(v: SessionView, opts: PlanOptions = {}): PlannedGame[] {
  if (rotation(v).length < 2 && !v.session.nextOverride) return [];
  const input = buildPlanInput(v, opts);
  if (input.depth === 0) return [];
  return planNext(input);
}

export { lineupKey };

// ─── player status for the UI ───────────────────────────────────────────────

export type PlayerState = "playing" | "next" | "resting" | "in-line" | "paused" | "left";

export function playerStates(v: SessionView): Map<string, PlayerState> {
  const out = new Map<string, PlayerState>();
  const court = onCourt(v);
  const next = new Set(v.forecast?.games[0] ? gamePlayers(v.forecast.games[0]) : []);
  const line = new Set(inLine(v).map((p) => p.id));
  for (const p of v.players) {
    if (p.status === "left") out.set(p.id, "left");
    else if (p.status === "paused") out.set(p.id, "paused");
    else if (court.has(p.id)) out.set(p.id, "playing");
    else if (next.has(p.id)) out.set(p.id, "next");
    else if (line.has(p.id)) out.set(p.id, "in-line");
    else out.set(p.id, "resting");
  }
  return out;
}

// ─── results & standings ────────────────────────────────────────────────────

export function resultFromScore(score1: number | null, score2: number | null): Result | null {
  if (score1 == null || score2 == null) return null;
  if (score1 > score2) return "team1";
  if (score2 > score1) return "team2";
  return "draw";
}

export interface Standing {
  id: string;
  name: string;
  status: "active" | "paused" | "left";
  gp: number;
  w: number;
  d: number;
  l: number;
  pf: number;
  pa: number;
  diff: number;
  pts: number;
  arrivalRank: number;
}

function stableRandom(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Points → fewer games → point diff → points scored → earlier arrival → random (stable). */
export function standings(v: SessionView): Standing[] {
  const { win, draw, loss } = v.session.scoring;
  const rows = new Map<string, Standing>(
    v.players.map((p) => [
      p.id,
      { id: p.id, name: p.name, status: p.status, gp: 0, w: 0, d: 0, l: 0, pf: 0, pa: 0, diff: 0, pts: 0, arrivalRank: p.arrivalRank },
    ]),
  );
  for (const g of v.games) {
    if (g.status !== "done" || !g.result) continue;
    const sides: [string[], number, number, boolean, boolean][] = [
      [g.team1, g.score1 ?? 0, g.score2 ?? 0, g.result === "team1", g.result === "team2"],
      [g.team2, g.score2 ?? 0, g.score1 ?? 0, g.result === "team2", g.result === "team1"],
    ];
    for (const [team, pf, pa, won, lost] of sides) {
      for (const id of team) {
        const r = rows.get(id);
        if (!r) continue;
        r.gp++;
        r.pf += pf;
        r.pa += pa;
        if (won) r.w++;
        else if (lost) r.l++;
        else r.d++;
      }
    }
  }
  const list = [...rows.values()].map((r) => ({ ...r, diff: r.pf - r.pa, pts: r.w * win + r.d * draw + r.l * loss }));
  return list.sort(
    (a, b) =>
      b.pts - a.pts ||
      a.gp - b.gp ||
      b.diff - a.diff ||
      b.pf - a.pf ||
      a.arrivalRank - b.arrivalRank ||
      stableRandom(v.session.id + a.id) - stableRandom(v.session.id + b.id),
  );
}
