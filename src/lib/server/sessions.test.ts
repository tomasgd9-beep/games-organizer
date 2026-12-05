import { describe, expect, it } from "vitest";
import { createSession, getSession, runCommand } from "./sessions";
import { gamePlayers, standings, playerStates } from "@/lib/domain/session";

const ids = (v: Awaited<ReturnType<typeof getSession>>) => Object.fromEntries(v!.players.map((p) => [p.name, p.id]));
const names = (v: Awaited<ReturnType<typeof getSession>>, list: string[]) =>
  list.map((id) => v!.players.find((p) => p.id === id)!.name).sort();

async function playNext(code: string, score: [number, number] | "draw" = [21, 15]) {
  let v = (await getSession(code))!;
  const next = v.forecast!.games[0];
  v = await runCommand(code, { type: "startGame", team1: next.team1, team2: next.team2 });
  const g = v.games.find((x) => x.status === "playing")!;
  v = await runCommand(code, score === "draw" ? { type: "finishGame", gameId: g.id, draw: true } : { type: "finishGame", gameId: g.id, score1: score[0], score2: score[1] });
  return { v, game: g };
}

describe("badminton session end to end", () => {
  it("runs a session with ad-hoc changes", async () => {
    const code = await createSession({ preset: "badminton", players: ["Ana", "Ben", "Cris", "Dani", "Eli", "Fer", "Gabo"] });
    let v = (await getSession(code))!;
    const P = ids(v);
    expect(v.forecast!.games).toHaveLength(3);
    // first game = first four to arrive
    expect(names(v, gamePlayers(v.forecast!.games[0]))).toEqual(["Ana", "Ben", "Cris", "Dani"]);

    await playNext(code);
    await playNext(code, "draw");

    // Skip me: someone due next rests now, and is first in the following game
    v = (await getSession(code))!;
    const skipper = v.forecast!.games[0].team1[0];
    v = await runCommand(code, { type: "setSkip", playerId: skipper, value: true });
    expect(gamePlayers(v.forecast!.games[0])).not.toContain(skipper);
    expect(gamePlayers(v.forecast!.games[1])).toContain(skipper);
    await playNext(code);
    v = (await getSession(code))!;
    expect(v.players.find((p) => p.id === skipper)!.playNext).toBe(true);
    expect(gamePlayers(v.forecast!.games[0])).toContain(skipper);
    await playNext(code);

    // Put me in: a resting player jumps in; whoever got bumped is first next time
    v = (await getSession(code))!;
    const eager = v.forecast!.games[0].resting[0];
    v = await runCommand(code, { type: "setPlayNext", playerId: eager, value: true });
    expect(gamePlayers(v.forecast!.games[0])).toContain(eager);
    await playNext(code);
    v = (await getSession(code))!;
    expect(v.players.some((p) => p.playNext)).toBe(true); // someone was bumped and now has priority

    // Custom 2v1 game counts fully
    v = await runCommand(code, { type: "setNext", team1: [P.Ana, P.Ben], team2: [P.Eli] });
    expect(names(v, gamePlayers(v.forecast!.games[0]))).toEqual(["Ana", "Ben", "Eli"]);
    const { game: custom } = await playNext(code, [15, 21]);
    v = (await getSession(code))!;
    expect(v.games.find((g) => g.id === custom.id)!.origin).toBe("custom");

    // Newcomer goes to the back of the line
    v = (await getSession(code))!;
    const startNext = v.forecast!.games[0];
    v = await runCommand(code, { type: "startGame", team1: startNext.team1, team2: startNext.team2 });
    v = await runCommand(code, { type: "addPlayer", name: "Hugo" });
    const hugo = v.players.find((p) => p.name === "Hugo")!;
    expect(hugo.waitFor.length).toBe(3); // 7 players, 4 on court → 3 ahead of Hugo
    expect(playerStates(v).get(hugo.id)).toBe("in-line");
    expect(gamePlayers(v.forecast!.games[0])).not.toContain(hugo.id);
    const playing = v.games.find((g) => g.status === "playing")!;
    await runCommand(code, { type: "finishGame", gameId: playing.id, score1: 10, score2: 21 });
    const ahead = new Set(hugo.waitFor);
    const startSeq = v.games.reduce((m, g) => Math.max(m, g.seq), 0);
    for (let i = 0; i < 8; i++) await playNext(code);
    v = (await getSession(code))!;
    const after = v.games.filter((g) => g.seq > startSeq && g.status === "done").sort((x, y) => x.seq - y.seq);
    const firstHugo = after.findIndex((g) => gamePlayers(g).includes(hugo.id));
    expect(firstHugo).toBeGreaterThanOrEqual(0);
    // Everyone who was waiting when Hugo arrived played before him...
    for (const id of ahead) expect(after.slice(0, firstHugo).some((g) => gamePlayers(g).includes(id))).toBe(true);
    // ...and Hugo played in the very next game after the last of them did.
    const lineClearedAt = Math.max(...[...ahead].map((id) => after.findIndex((g) => gamePlayers(g).includes(id))));
    expect(firstHugo).toBe(lineClearedAt + 1);

    // Re-roll changes the next lineup
    const before = v.forecast!.games[0];
    v = await runCommand(code, { type: "reroll" });
    expect(JSON.stringify(v.forecast!.games[0])).not.toEqual(JSON.stringify(before));

    // Remove + come back = back of the line, stats kept
    const gaboGamesBefore = v.games.filter((g) => gamePlayers(g).includes(P.Gabo)).length;
    if (!v.games.some((g) => g.status === "playing" && gamePlayers(g).includes(P.Gabo))) {
      v = await runCommand(code, { type: "removePlayer", playerId: P.Gabo });
      expect(v.forecast!.games.flatMap(gamePlayers)).not.toContain(P.Gabo);
      v = await runCommand(code, { type: "addPlayer", name: "gabo" });
      expect(v.players.find((p) => p.id === P.Gabo)!.status).toBe("active");
      expect(v.games.filter((g) => gamePlayers(g).includes(P.Gabo)).length).toBe(gaboGamesBefore);
    }

    // Standings: points → fewer games → diff → scored → arrival
    const st = standings(v);
    expect(st[0].pts).toBeGreaterThanOrEqual(st[st.length - 1].pts);
    const drawn = v.games.filter((g) => g.result === "draw");
    expect(drawn.length).toBeGreaterThanOrEqual(1);

    // Can't start while court is busy
    const n = v.forecast!.games[0];
    await runCommand(code, { type: "startGame", team1: n.team1, team2: n.team2 });
    const n2 = (await getSession(code))!.forecast!.games[0];
    await expect(runCommand(code, { type: "startGame", team1: n2.team1, team2: n2.team2 })).rejects.toThrow(/Finish/);

    // Version bumps on each change
    expect((await getSession(code))!.session.version).toBeGreaterThan(20);
  });

  it("playing the suggested games never gives anyone priority", async () => {
    const code = await createSession({ players: ["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8", "P9"] });
    for (let i = 0; i < 12; i++) {
      await playNext(code);
      const v = (await getSession(code))!;
      expect(v.players.filter((p) => p.playNext).map((p) => p.name)).toEqual([]);
    }
  });

  it("finishing needs a score or a draw", async () => {
    const code = await createSession({ players: ["A1", "B1", "C1", "D1"] });
    const v = (await getSession(code))!;
    const n = v.forecast!.games[0];
    const v2 = await runCommand(code, { type: "startGame", team1: n.team1, team2: n.team2 });
    const g = v2.games[0];
    await expect(runCommand(code, { type: "finishGame", gameId: g.id })).rejects.toThrow(/draw/);
    const v3 = await runCommand(code, { type: "finishGame", gameId: g.id, score1: 20, score2: 20 });
    expect(v3.games[0].result).toBe("draw");
  });

  it("badminton scores win 1 · draw 1 · loss 0 by default", async () => {
    const code = await createSession({ preset: "badminton", players: ["W1", "W2", "W3", "W4"] });
    expect((await getSession(code))!.session.scoring).toEqual({ win: 1, draw: 1, loss: 0 });
    const other = await createSession({ preset: "tennis", players: ["T1", "T2", "T3", "T4"] });
    expect((await getSession(other))!.session.scoring).toEqual({ win: 3, draw: 1, loss: 0 });
  });

  it("pause: out of the rotation with no catch-up, resume puts them straight back", async () => {
    const code = await createSession({ players: ["Q1", "Q2", "Q3", "Q4", "Q5", "Q6"] });
    let v = (await getSession(code))!;
    const q6 = v.players.find((p) => p.name === "Q6")!.id;
    v = await runCommand(code, { type: "pausePlayer", playerId: q6, value: true });
    expect(v.forecast!.games.flatMap(gamePlayers)).not.toContain(q6);
    for (let i = 0; i < 3; i++) await playNext(code);
    v = await runCommand(code, { type: "pausePlayer", playerId: q6, value: false });
    expect(v.players.find((p) => p.id === q6)!.status).toBe("active");
    expect(v.players.find((p) => p.id === q6)!.waitFor).toEqual([]); // not sent to the back of the line
    expect(v.forecast!.games.flatMap(gamePlayers)).toContain(q6);
  });

  it("fixed pairs from setup always play together", async () => {
    const code = await createSession({ players: ["F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8"], fixedPairs: [["F1", "F2"]] });
    const v0 = (await getSession(code))!;
    const [a, b] = v0.session.fixedPairs[0];
    for (let i = 0; i < 6; i++) await playNext(code);
    const v = (await getSession(code))!;
    for (const g of v.games) {
      const all = gamePlayers(g);
      expect(all.includes(a)).toBe(all.includes(b));
      if (all.includes(a)) expect(g.team1.includes(a)).toBe(g.team1.includes(b));
    }
  });

  it("skipping one of a fixed pair splits them for that game only", async () => {
    // 5 people: with S1 skipping, the other 4 must all play — only possible if S2 can play without S1.
    const code = await createSession({ players: ["S1", "S2", "S3", "S4", "S5"], fixedPairs: [["S1", "S2"]] });
    let v = (await getSession(code))!;
    const [a, b] = v.session.fixedPairs[0];
    v = await runCommand(code, { type: "setSkip", playerId: a, value: true });
    const next = v.forecast!.games[0];
    expect(gamePlayers(next)).not.toContain(a);
    expect(gamePlayers(next)).toHaveLength(4);
    expect(gamePlayers(next)).toContain(b);
    const after = v.forecast!.games[1];
    expect(gamePlayers(after)).toContain(a); // skipper first in the game after…
    expect(after.team1.includes(a) ? after.team1 : after.team2).toContain(b); // …back with their partner
  });

  it("games-per-person limit ends the session once everyone has played their games", async () => {
    const code = await createSession({ players: ["L1", "L2", "L3", "L4", "L5", "L6"], gameLimit: { type: "perPlayer", n: 2 } });
    let v = (await getSession(code))!;
    let guard = 0;
    while (v.forecast!.games.length && guard++ < 10) v = (await playNext(code)).v;
    for (const p of v.players) expect(gamePlayers({ team1: [], team2: [] }).length + v.games.filter((g) => gamePlayers(g).includes(p.id)).length).toBeGreaterThanOrEqual(2);
    expect(v.games.length).toBe(3); // 6 × 2 = 12 spots = 3 games
    expect(v.forecast!.games).toEqual([]);
  });

  it("total-games limit stops after that many games", async () => {
    const code = await createSession({ players: ["G1", "G2", "G3", "G4", "G5"], gameLimit: { type: "total", n: 2 } });
    let v = (await getSession(code))!;
    expect(v.forecast!.games).toHaveLength(2);
    await playNext(code);
    v = (await playNext(code)).v;
    expect(v.forecast!.games).toEqual([]);
  });

  it("arrival between games only waits for the people who sat out the last game", async () => {
    const code = await createSession({ players: ["B1", "B2", "B3", "B4", "B5", "B6", "B7"] });
    await playNext(code);
    const before = (await getSession(code))!;
    const last = before.games.at(-1)!;
    const v = await runCommand(code, { type: "addPlayer", name: "B8" });
    const b8 = v.players.find((p) => p.name === "B8")!;
    expect(b8.waitFor.length).toBe(3);
    for (const id of gamePlayers(last)) expect(b8.waitFor).not.toContain(id);
  });

  it("upcoming games don't reshuffle on their own", async () => {
    const code = await createSession({ players: ["U1", "U2", "U3", "U4", "U5", "U6", "U7", "U8"] });
    let kept = 0;
    for (let i = 0; i < 8; i++) {
      const shown = (await getSession(code))!.forecast!.games[1];
      await playNext(code);
      const now = (await getSession(code))!.forecast!.games[0];
      if (JSON.stringify([shown.team1, shown.team2]) === JSON.stringify([now.team1, now.team2])) kept++;
    }
    expect(kept).toBeGreaterThanOrEqual(7);
  });
});
