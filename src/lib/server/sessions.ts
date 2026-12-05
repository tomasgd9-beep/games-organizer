import "server-only";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { getDb, schema, type DB } from "@/lib/db";
import {
  activePlayers,
  computeForecast,
  courtsFull,
  gamePlayers,
  lineupKey,
  liveGames,
  onCourt,
  resultFromScore,
  rotation,
  type ForecastGame,
  type SessionView,
} from "@/lib/domain/session";
import type { Command } from "@/lib/domain/commands";

const { sessions, sessionPlayers, players, games } = schema;

export class CommandError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
type Q = DB | Tx;

const slim = (gs: { team1: string[]; team2: string[]; resting: string[] }[]) => gs.map(({ team1, team2, resting }) => ({ team1, team2, resting }));

/** Shown plan + "nobody intervened" plan, each kept close to what was there before. */
function buildForecast(v: SessionView, shown: ForecastGame[] = [], baseline: ForecastGame[] = []) {
  return {
    version: v.session.version,
    games: slim(computeForecast(v, { previous: shown })),
    baseline: slim(computeForecast(v, { withRequests: false, previous: baseline })),
  };
}

// ─── loading ────────────────────────────────────────────────────────────────

export async function loadView(q: Q, code: string): Promise<SessionView | null> {
  const [s] = await q.select().from(sessions).where(eq(sessions.code, code.toLowerCase()));
  if (!s) return null;
  const sp = await q
    .select({
      id: players.id,
      name: players.name,
      status: sessionPlayers.status,
      arrivalRank: sessionPlayers.arrivalRank,
      joinedSeq: sessionPlayers.joinedSeq,
      waitFor: sessionPlayers.waitFor,
      skipNext: sessionPlayers.skipNext,
      playNext: sessionPlayers.playNext,
    })
    .from(sessionPlayers)
    .innerJoin(players, eq(players.id, sessionPlayers.playerId))
    .where(eq(sessionPlayers.sessionId, s.id))
    .orderBy(asc(sessionPlayers.arrivalRank));
  const gs = await q.select().from(games).where(eq(games.sessionId, s.id)).orderBy(asc(games.seq));
  return {
    session: {
      id: s.id,
      code: s.code,
      name: s.name,
      preset: s.preset,
      format: s.format as "doubles" | "singles",
      courts: s.courts,
      scoring: s.scoring,
      nextOverride: s.nextOverride ?? null,
      avoid: s.avoid ?? [],
      fixedPairs: s.fixedPairs ?? [],
      gameLimit: s.gameLimit ?? null,
      version: s.version,
      createdAt: s.createdAt.toISOString(),
    },
    players: sp.map((p) => ({ ...p, status: p.status as "active" | "paused" | "left" })),
    games: gs.map((g) => ({
      id: g.id,
      seq: g.seq,
      court: g.court,
      status: g.status as "playing" | "done" | "void",
      origin: g.origin as "auto" | "custom",
      team1: g.team1,
      team2: g.team2,
      available: g.available,
      score1: g.score1,
      score2: g.score2,
      result: g.result as "team1" | "team2" | "draw" | null,
      startedAt: g.startedAt.toISOString(),
      finishedAt: g.finishedAt?.toISOString() ?? null,
    })),
    forecast: s.forecast ?? null,
  };
}

/** Return the view with an up-to-date forecast (recomputes and caches if stale). */
export async function getSession(code: string): Promise<SessionView | null> {
  const db = await getDb();
  const v = await loadView(db, code);
  if (!v) return null;
  if (!v.forecast || v.forecast.version !== v.session.version) {
    const fc = buildForecast(v, v.forecast?.games, v.forecast?.baseline);
    await db.update(sessions).set({ forecast: fc }).where(eq(sessions.id, v.session.id));
    v.forecast = fc;
  }
  return v;
}

// ─── creating ───────────────────────────────────────────────────────────────

const nameKey = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();

async function upsertPlayer(q: Q, rawName: string): Promise<{ id: string; name: string }> {
  const name = rawName.trim().replace(/\s+/g, " ");
  if (!name) throw new CommandError("Name can't be empty");
  if (name.length > 40) throw new CommandError("Name is too long");
  const key = nameKey(name);
  const [row] = await q
    .insert(players)
    .values({ name, nameKey: key })
    .onConflictDoUpdate({ target: players.nameKey, set: { lastSeenAt: sql`now()` } })
    .returning({ id: players.id, name: players.name });
  return row;
}

function makeCode(preset: string): string {
  const d = new Date();
  const mon = d.toLocaleString("en-US", { month: "short", timeZone: "America/Toronto" }).toLowerCase();
  const day = d.toLocaleString("en-US", { day: "numeric", timeZone: "America/Toronto" });
  const rand = Math.random().toString(36).slice(2, 5);
  return `${preset}-${mon}${day}-${rand}`.replace(/[^a-z0-9-]/g, "");
}

export interface CreateInput {
  name?: string;
  preset?: string;
  format?: "doubles" | "singles";
  courts?: number;
  scoring?: { win: number; draw: number; loss: number };
  /** Pairs of names (must also be in players). */
  fixedPairs?: [string, string][];
  gameLimit?: { type: "perPlayer" | "total"; n: number } | null;
  players: string[];
}

export const DEFAULT_SCORING: Record<string, { win: number; draw: number; loss: number }> = {
  badminton: { win: 1, draw: 1, loss: 0 },
};
const scoringFor = (preset: string) => DEFAULT_SCORING[preset] ?? { win: 3, draw: 1, loss: 0 };

function cleanLimit(l: CreateInput["gameLimit"]) {
  if (!l || !Number.isInteger(l.n) || l.n < 1 || l.n > 999) return null;
  return { type: l.type === "total" ? "total" : "perPlayer", n: l.n } as const;
}

export async function createSession(input: CreateInput): Promise<string> {
  const db = await getDb();
  const preset = (input.preset ?? "badminton").toLowerCase();
  const names = Array.from(new Map(input.players.map((n) => [nameKey(n), n])).values()).filter((n) => n.trim());
  return db.transaction(async (tx) => {
    let code = makeCode(preset);
    for (let i = 0; i < 5; i++) {
      const [taken] = await tx.select({ id: sessions.id }).from(sessions).where(eq(sessions.code, code));
      if (!taken) break;
      code = makeCode(preset);
    }
    const label =
      input.name?.trim() ||
      `${preset[0].toUpperCase()}${preset.slice(1)} · ${new Date().toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "America/Toronto" })}`;
    const [s] = await tx
      .insert(sessions)
      .values({
        code,
        name: label,
        preset,
        format: input.format ?? "doubles",
        courts: Math.min(20, Math.max(1, input.courts ?? 1)),
        scoring: input.scoring ?? scoringFor(preset),
        gameLimit: cleanLimit(input.gameLimit),
      })
      .returning({ id: sessions.id });
    let rank = 0;
    const idByKey = new Map<string, string>();
    for (const n of names) {
      const p = await upsertPlayer(tx, n);
      idByKey.set(nameKey(n), p.id);
      await tx.insert(sessionPlayers).values({ sessionId: s.id, playerId: p.id, arrivalRank: rank++, joinedSeq: 0 });
    }
    const used = new Set<string>();
    const pairs: [string, string][] = [];
    for (const [a, b] of input.fixedPairs ?? []) {
      const ia = idByKey.get(nameKey(a));
      const ib = idByKey.get(nameKey(b));
      if (!ia || !ib || ia === ib || used.has(ia) || used.has(ib)) continue;
      used.add(ia).add(ib);
      pairs.push([ia, ib]);
    }
    if (pairs.length) await tx.update(sessions).set({ fixedPairs: pairs }).where(eq(sessions.id, s.id));
    return code;
  });
}

export async function listRoster(): Promise<{ id: string; name: string }[]> {
  const db = await getDb();
  return db.select({ id: players.id, name: players.name }).from(players).orderBy(desc(players.lastSeenAt)).limit(200);
}

export async function listRecentSessions() {
  const db = await getDb();
  return db
    .select({ code: sessions.code, name: sessions.name, updatedAt: sessions.updatedAt })
    .from(sessions)
    .orderBy(desc(sessions.updatedAt))
    .limit(10);
}

// ─── commands ───────────────────────────────────────────────────────────────

export type { Command };

function validateLineup(v: SessionView, team1: string[], team2: string[]) {
  const all = [...team1, ...team2];
  if (team1.length < 1 || team2.length < 1 || team1.length > 2 || team2.length > 2) throw new CommandError("Each side needs 1 or 2 players");
  if (new Set(all).size !== all.length) throw new CommandError("Someone is on both sides");
  const active = new Set(activePlayers(v).map((p) => p.id));
  for (const id of all)
    if (!active.has(id)) {
      const p = v.players.find((x) => x.id === id);
      throw new CommandError(p?.status === "paused" ? `${p.name} is paused — resume them first` : "That player isn't in the session");
    }
}

function finishFields(c: { score1?: number | null; score2?: number | null; draw?: boolean }) {
  const s1 = c.score1 ?? null;
  const s2 = c.score2 ?? null;
  for (const s of [s1, s2]) if (s != null && (!Number.isInteger(s) || s < 0 || s > 999)) throw new CommandError("Scores must be whole numbers");
  const result = c.draw ? "draw" : resultFromScore(s1, s2);
  if (!result) throw new CommandError("Enter both scores, or call it a draw");
  return { score1: s1, score2: s2, result };
}

async function apply(tx: Tx, v: SessionView, c: Command): Promise<void> {
  const sid = v.session.id;
  const sp = (playerId: string) => and(eq(sessionPlayers.sessionId, sid), eq(sessionPlayers.playerId, playerId));
  const findPlayer = (id: string) => {
    const p = v.players.find((x) => x.id === id);
    if (!p) throw new CommandError("Player not found", 404);
    return p;
  };
  const gameCount = liveGames(v).length;
  /** The next game exactly as people see it on screen. */
  const shownNext = () =>
    (v.forecast?.version === v.session.version ? v.forecast.games[0] : undefined) ??
    computeForecast(v, { previous: v.forecast?.games })[0];
  const waitingNow = () => {
    // Ahead of a new arrival: whoever is resting right now. During a game that's everyone not on court;
    // between games it's everyone who sat out the last game (those who just played aren't "waiting").
    const court = onCourt(v);
    const last = liveGames(v).at(-1);
    const justPlayed = court.size ? court : new Set(last ? gamePlayers(last) : []);
    return activePlayers(v).filter((p) => !justPlayed.has(p.id)).map((p) => p.id);
  };

  switch (c.type) {
    case "addPlayer": {
      const p = await upsertPlayer(tx, c.name);
      const existing = v.players.find((x) => x.id === p.id);
      const waitFor = gameCount > 0 ? waitingNow().filter((id) => id !== p.id) : [];
      if (existing?.status === "active") throw new CommandError(`${p.name} is already here`);
      if (existing?.status === "paused") {
        await tx.update(sessionPlayers).set({ status: "active" }).where(sp(p.id));
        return;
      }
      if (existing) {
        await tx.update(sessionPlayers).set({ status: "active", joinedSeq: gameCount, waitFor, skipNext: false, playNext: false }).where(sp(p.id));
      } else {
        const rank = v.players.reduce((m, x) => Math.max(m, x.arrivalRank), -1) + 1;
        await tx.insert(sessionPlayers).values({ sessionId: sid, playerId: p.id, arrivalRank: rank, joinedSeq: gameCount, waitFor });
      }
      return;
    }
    case "removePlayer": {
      findPlayer(c.playerId);
      if (onCourt(v).has(c.playerId)) throw new CommandError("Finish their game first");
      await tx.update(sessionPlayers).set({ status: "left", waitFor: [], skipNext: false, playNext: false }).where(sp(c.playerId));
      for (const p of v.players)
        if (p.waitFor.includes(c.playerId))
          await tx.update(sessionPlayers).set({ waitFor: p.waitFor.filter((x) => x !== c.playerId) }).where(sp(p.id));
      if (v.session.nextOverride && gamePlayers(v.session.nextOverride).includes(c.playerId))
        await tx.update(sessions).set({ nextOverride: null }).where(eq(sessions.id, sid));
      return;
    }
    case "pausePlayer": {
      const p = findPlayer(c.playerId);
      if (p.status === "left") throw new CommandError("They've left the session — add them back instead");
      if (c.value && onCourt(v).has(p.id)) throw new CommandError("Finish their game first");
      await tx
        .update(sessionPlayers)
        .set({ status: c.value ? "paused" : "active", skipNext: false, playNext: false })
        .where(sp(p.id));
      if (c.value && v.session.nextOverride && gamePlayers(v.session.nextOverride).includes(p.id))
        await tx.update(sessions).set({ nextOverride: null }).where(eq(sessions.id, sid));
      return;
    }
    case "setPair": {
      findPlayer(c.a);
      findPlayer(c.b);
      if (c.a === c.b) throw new CommandError("Pick two different people");
      const rest = v.session.fixedPairs.filter(([x, y]) => ![c.a, c.b].includes(x) && ![c.a, c.b].includes(y));
      await tx.update(sessions).set({ fixedPairs: [...rest, [c.a, c.b]] }).where(eq(sessions.id, sid));
      return;
    }
    case "clearPair":
      await tx
        .update(sessions)
        .set({ fixedPairs: v.session.fixedPairs.filter(([x, y]) => x !== c.playerId && y !== c.playerId) })
        .where(eq(sessions.id, sid));
      return;
    case "setSkip":
      findPlayer(c.playerId);
      await tx.update(sessionPlayers).set({ skipNext: c.value, ...(c.value ? { playNext: false } : {}) }).where(sp(c.playerId));
      return;
    case "setPlayNext":
      findPlayer(c.playerId);
      await tx.update(sessionPlayers).set({ playNext: c.value, ...(c.value ? { skipNext: false } : {}) }).where(sp(c.playerId));
      return;
    case "reroll": {
      const next = shownNext();
      if (!next) throw new CommandError("Nothing to re-roll");
      await tx.update(sessions).set({ avoid: [...v.session.avoid, lineupKey(next.team1, next.team2)], nextOverride: null }).where(eq(sessions.id, sid));
      return;
    }
    case "setNext":
      validateLineup(v, c.team1, c.team2);
      await tx.update(sessions).set({ nextOverride: { team1: c.team1, team2: c.team2 } }).where(eq(sessions.id, sid));
      return;
    case "clearNext":
      await tx.update(sessions).set({ nextOverride: null }).where(eq(sessions.id, sid));
      return;
    case "startGame": {
      validateLineup(v, c.team1, c.team2);
      if (courtsFull(v)) throw new CommandError(v.session.courts > 1 ? "All courts are busy — finish a game first" : "Finish the game on court first", 409);
      const actual = [...c.team1, ...c.team2];
      const court = onCourt(v);
      if (actual.some((id) => court.has(id))) throw new CommandError("Someone in that game is already on court", 409);

      // Who would have played if nobody had intervened? Anyone bumped gets priority next game.
      const baseline = (v.forecast?.version === v.session.version ? v.forecast.baseline?.[0] : undefined) ??
        computeForecast(v, { withRequests: false, previous: v.forecast?.baseline })[0];
      const skippers = activePlayers(v).filter((p) => p.skipNext).map((p) => p.id);
      const bumped = baseline ? gamePlayers(baseline).filter((id) => !actual.includes(id)) : [];
      const priority = new Set([...skippers, ...bumped].filter((id) => !actual.includes(id)));

      const rot = rotation(v).filter((id) => !court.has(id));
      const available = Array.from(new Set([...rot, ...actual]));
      const usedCourts = new Set(v.games.filter((g) => g.status === "playing").map((g) => g.court));
      let courtNo = 1;
      while (usedCourts.has(courtNo)) courtNo++;
      const forecastNext = shownNext();
      const origin =
        !v.session.nextOverride && forecastNext && lineupKey(forecastNext.team1, forecastNext.team2) === lineupKey(c.team1, c.team2) ? "auto" : "custom";
      const seq = v.games.reduce((m, g) => Math.max(m, g.seq), 0) + 1;

      await tx.insert(games).values({ sessionId: sid, seq, court: courtNo, origin, team1: c.team1, team2: c.team2, available });
      for (const p of activePlayers(v)) {
        const plays = actual.includes(p.id);
        const waitFor = plays ? [] : p.waitFor.filter((id) => !actual.includes(id));
        const lineCleared = p.waitFor.length > 0 && waitFor.length === 0; // newcomer's turn has come
        const playNext = plays ? false : priority.has(p.id) || lineCleared ? true : p.playNext;
        const skipNext = plays ? false : priority.has(p.id) ? false : p.skipNext;
        if (waitFor.length !== p.waitFor.length || playNext !== p.playNext || skipNext !== p.skipNext)
          await tx.update(sessionPlayers).set({ waitFor, playNext, skipNext }).where(sp(p.id));
      }
      await tx.update(sessions).set({ nextOverride: null, avoid: [] }).where(eq(sessions.id, sid));
      return;
    }
    case "finishGame":
    case "editGame": {
      const g = v.games.find((x) => x.id === c.gameId);
      if (!g) throw new CommandError("Game not found", 404);
      if (c.type === "finishGame" && g.status !== "playing") throw new CommandError("That game is already finished", 409);
      if (g.status === "void") throw new CommandError("That game was removed", 409);
      await tx
        .update(games)
        .set({ ...finishFields(c), status: "done", finishedAt: g.finishedAt ? undefined : new Date() })
        .where(eq(games.id, g.id));
      return;
    }
    case "voidGame": {
      const g = v.games.find((x) => x.id === c.gameId);
      if (!g) throw new CommandError("Game not found", 404);
      await tx.update(games).set({ status: "void" }).where(eq(games.id, g.id));
      return;
    }
    case "updateSession": {
      const set: Partial<typeof sessions.$inferInsert> = {};
      if (c.name?.trim()) set.name = c.name.trim().slice(0, 80);
      if (c.courts) set.courts = Math.min(20, Math.max(1, Math.floor(c.courts)));
      if (c.format) set.format = c.format;
      if (c.scoring) set.scoring = c.scoring;
      if (c.gameLimit !== undefined) set.gameLimit = cleanLimit(c.gameLimit);
      await tx.update(sessions).set(set).where(eq(sessions.id, sid));
      return;
    }
    default:
      throw new CommandError("Unknown command");
  }
}

/**
 * Run one command atomically. Commands for a session are serialised by locking its row,
 * so two phones can never overwrite each other — each change is applied on top of the latest state.
 */
export async function runCommand(code: string, command: Command): Promise<SessionView> {
  const db = await getDb();
  return db.transaction(async (tx) => {
    const [locked] = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(eq(sessions.code, code.toLowerCase()))
      .for("update");
    if (!locked) throw new CommandError("Session not found", 404);
    const before = (await loadView(tx, code))!;
    await apply(tx, before, command);
    await tx
      .update(sessions)
      .set({ version: sql`${sessions.version} + 1`, updatedAt: new Date() })
      .where(eq(sessions.id, locked.id));
    const after = (await loadView(tx, code))!;
    // Keep what people already saw as upcoming, unless the change makes it a worse choice.
    const started = command.type === "startGame";
    const shown = before.forecast?.games ?? [];
    const base = before.forecast?.baseline ?? shown;
    const fc = buildForecast(after, started ? shown.slice(1) : shown, started ? base.slice(1) : base);
    await tx.update(sessions).set({ forecast: fc }).where(eq(sessions.id, locked.id));
    after.forecast = fc;
    return after;
  });
}

