import { boolean, integer, jsonb, pgTable, primaryKey, text, timestamp, uuid, index } from "drizzle-orm/pg-core";

/** Reusable roster across sessions. */
export const players = pgTable("players", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  nameKey: text("name_key").notNull().unique(), // lower-cased, trimmed
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type Scoring = { win: number; draw: number; loss: number };
export type Lineup = { team1: string[]; team2: string[] };
export type GameLimit = { type: "perPlayer" | "total"; n: number };
type ForecastGame = { team1: string[]; team2: string[]; resting: string[] };
/** games: what people see. baseline: what the app would pick if nobody intervened (to spot who got bumped). */
export type Forecast = { version: number; games: ForecastGame[]; baseline?: ForecastGame[] };

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  preset: text("preset").notNull().default("badminton"),
  format: text("format").notNull().default("doubles"), // 'doubles' | 'singles'
  courts: integer("courts").notNull().default(1),
  scoring: jsonb("scoring").$type<Scoring>().notNull().default({ win: 3, draw: 1, loss: 0 }),
  /** Next game chosen by hand (custom game / swap). Null = scheduler decides. */
  nextOverride: jsonb("next_override").$type<Lineup | null>(),
  /** Lineups rejected with "re-roll" since the last game started. */
  avoid: jsonb("avoid").$type<string[]>().notNull().default([]),
  /** Pairs (player ids) who always play together on the same side. */
  fixedPairs: jsonb("fixed_pairs").$type<[string, string][]>().notNull().default([]),
  /** Optional limit: games per person, or total games. Null = keep rotating. */
  gameLimit: jsonb("game_limit").$type<GameLimit | null>(),
  version: integer("version").notNull().default(0),
  /** Cached next-3 plan. Derived data — safe to recompute at any time. */
  forecast: jsonb("forecast").$type<Forecast | null>(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessionPlayers = pgTable(
  "session_players",
  {
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    playerId: uuid("player_id").notNull().references(() => players.id),
    status: text("status").notNull().default("active"), // 'active' | 'paused' | 'left'
    /** Order of first arrival (tie-breaks, "who got here earlier"). */
    arrivalRank: integer("arrival_rank").notNull(),
    /** Game count when they last (re)joined — fair share counts from here. */
    joinedSeq: integer("joined_seq").notNull().default(0),
    /** Back of the line: people who must play before this player is eligible. */
    waitFor: jsonb("wait_for").$type<string[]>().notNull().default([]),
    /** "Skip me" for the next game. */
    skipNext: boolean("skip_next").notNull().default(false),
    /** Must play the next game ("put me in", or was skipped / bumped last game). */
    playNext: boolean("play_next").notNull().default(false),
    joinedAt: timestamp("joined_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.playerId] })],
);

export const games = pgTable(
  "games",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sessionId: uuid("session_id").notNull().references(() => sessions.id, { onDelete: "cascade" }),
    seq: integer("seq").notNull(),
    court: integer("court").notNull().default(1),
    status: text("status").notNull().default("playing"), // 'playing' | 'done' | 'void'
    origin: text("origin").notNull().default("auto"), // 'auto' | 'custom'
    team1: jsonb("team1").$type<string[]>().notNull(),
    team2: jsonb("team2").$type<string[]>().notNull(),
    /** Who was in the rotation when it started (playing or resting). */
    available: jsonb("available").$type<string[]>().notNull(),
    score1: integer("score1"),
    score2: integer("score2"),
    result: text("result"), // 'team1' | 'team2' | 'draw'
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [index("games_session_seq").on(t.sessionId, t.seq)],
);
