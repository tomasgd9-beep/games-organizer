import { describe, expect, it } from "vitest";
import { planNext, lineupKey, type HistoryGame, type PlannedGame } from "./index";
import { rotationMetrics } from "./metrics";

const ids = (n: number) => "ABCDEFGHIJKLMNOPQRSTUVWX".slice(0, n).split("");

function simulate(n: number, games: number): HistoryGame[] {
  const players = ids(n);
  const h: HistoryGame[] = [];
  while (h.length < games) {
    const [g] = planNext({ history: h, available: players, seed: "bench" });
    h.push(g);
  }
  return h;
}

describe("benchmark gate — 1 court doubles", () => {
  // These limits are what "fresh and fair" means for this app. Do not loosen them to make a change pass.
  for (const n of [7, 8, 9]) {
    it(`${n} players stay fresh and fair`, () => {
      const m = rotationMetrics(simulate(n, 24), ids(n));
      expect(m.gamesSpread).toBeLessThanOrEqual(1);
      expect(m.pctIdentical).toBe(0);
      expect(m.pctFeelsSame).toBeLessThanOrEqual(12);
      expect(m.sameFourMax).toBeLessThanOrEqual(2);
      expect(m.maxRestStreak).toBeLessThanOrEqual(Math.ceil((n - 4) / 4) + 1);
      expect(m.partnersUsed).toBeGreaterThanOrEqual(m.pairs - 1);
    });
  }

  it("9 players over 15 games: everyone shares a court with everyone, partners barely repeat", () => {
    for (const seed of ["s1", "s2", "s3", "s4"]) {
      const players = ids(9);
      const h: HistoryGame[] = [];
      while (h.length < 15) h.push(planNext({ history: h, available: players, seed })[0]);
      const m = rotationMetrics(h, players);
      const court = new Set<string>();
      for (const g of h) {
        const pl = [...g.team1, ...g.team2];
        for (let i = 0; i < pl.length; i++) for (let j = i + 1; j < pl.length; j++) court.add([pl[i], pl[j]].sort().join());
      }
      expect(court.size).toBe(36);
      expect(m.maxPartnerRepeat).toBeLessThanOrEqual(2);
      expect(m.gamesSpread).toBeLessThanOrEqual(1);
    }
  });

  it("8 players never split into two groups of 4", () => {
    const m = rotationMetrics(simulate(8, 18), ids(8));
    expect(m.sameFourMax).toBe(1);
    expect(m.oppMin).toBeGreaterThanOrEqual(1);
  });

  it("6 players rest with varied people (not the same 2 together)", () => {
    const m = rotationMetrics(simulate(6, 24), ids(6));
    expect(m.restPairsUsed).toBe(15);
    expect(m.restPairMax).toBeLessThanOrEqual(3);
    expect(m.gamesSpread).toBeLessThanOrEqual(1);
  });

  it("5 players: everyone rests in turn and nobody repeats an identical game", () => {
    const m = rotationMetrics(simulate(5, 15), ids(5));
    expect(m.maxRestStreak).toBe(1);
    expect(m.pctIdentical).toBe(0);
    expect(m.gamesSpread).toBe(0);
  });

  it("5 players: no game repeats exactly — all 15 lineups in 15 games", () => {
    for (const seed of ["bench", "s1", "s2"]) {
      const players = ids(5);
      const h: HistoryGame[] = [];
      while (h.length < 15) h.push(planNext({ history: h, available: players, seed })[0]);
      expect(new Set(h.map((g) => lineupKey(g.team1, g.team2))).size).toBe(15);
      expect(rotationMetrics(h, players).gamesSpread).toBe(0);
    }
  });

  it("4 players rotate partners", () => {
    const h = simulate(4, 6);
    const keys = h.map((g) => lineupKey(g.team1, g.team2));
    expect(new Set(keys.slice(0, 3)).size).toBe(3);
  });
});

describe("pins and ad-hoc", () => {
  const players = ids(7);
  const base = simulate(7, 5);
  const plan = (extra: Partial<Parameters<typeof planNext>[0]> = {}) =>
    planNext({ history: base, available: players, seed: "x", ...extra });
  const inGame = (g: PlannedGame, id: string) => [...g.team1, ...g.team2].includes(id);

  it("plans 3 games", () => {
    expect(plan()).toHaveLength(3);
  });

  it("skip me: rests next game, plays the one after when pinned", () => {
    const who = [...plan()[0].team1][0];
    const p = plan({ pins: [{ mustRest: [who] }, { mustPlay: [who] }] });
    expect(inGame(p[0], who)).toBe(false);
    expect(inGame(p[1], who)).toBe(true);
  });

  it("put me in: plays next game", () => {
    const who = plan()[0].resting[0];
    expect(inGame(plan({ pins: [{ mustPlay: [who] }] })[0], who)).toBe(true);
  });

  it("re-roll avoids the rejected lineup", () => {
    const g = plan()[0];
    const r = plan({ pins: [{ avoid: [lineupKey(g.team1, g.team2)] }] })[0];
    expect(lineupKey(r.team1, r.team2)).not.toBe(lineupKey(g.team1, g.team2));
  });

  it("locked custom game is used as-is", () => {
    const locked = { team1: ["A", "B"], team2: ["C"] };
    const p = plan({ pins: [{ locked }] });
    expect(p[0].team1).toEqual(["A", "B"]);
    expect(p[0].team2).toEqual(["C"]);
  });

  it("newcomer waits until everyone already waiting has played", () => {
    const waiting = plan()[0].resting; // pretend these were waiting when H arrived
    const p = planNext({
      history: base,
      available: [...players, "H"],
      waitFor: { H: waiting },
      activeFrom: { H: base.length },
      seed: "x",
    });
    // H can't play until every one of `waiting` has played in an earlier planned game
    p.forEach((g, i) => {
      if (inGame(g, "H")) {
        const before = p.slice(0, i).flatMap((x) => [...x.team1, ...x.team2]);
        for (const w of waiting) expect(before.includes(w)).toBe(true);
      }
    });
    expect(inGame(p[0], "H")).toBe(false);
  });

  it("is deterministic", () => {
    expect(plan()).toEqual(plan());
  });

  it("handles 3 players with a 2v1 and 2 players with 1v1", () => {
    expect(planNext({ history: [], available: ["A", "B", "C"] })[0].team1).toHaveLength(2);
    expect(planNext({ history: [], available: ["A", "B"] })[0].team1).toHaveLength(1);
  });

  it("singles format", () => {
    const g = planNext({ history: [], available: ids(5), format: "singles" })[0];
    expect(g.team1).toHaveLength(1);
    expect(g.team2).toHaveLength(1);
  });

  it("first game favours earliest arrivals", () => {
    const g = planNext({ history: [], available: ids(7), arrivalRank: Object.fromEntries(ids(7).map((x, i) => [x, i])) })[0];
    expect([...g.team1, ...g.team2].sort()).toEqual(["A", "B", "C", "D"]);
  });

  it("large group stays fast", () => {
    const t = performance.now();
    planNext({ history: simulate(9, 6), available: ids(20) });
    expect(performance.now() - t).toBeLessThan(3000);
  });

  it("fixed pairs always play together on the same side, and rotation stays fair", () => {
    const players = ids(8);
    const fixedPairs: [string, string][] = [["A", "B"], ["C", "D"]];
    const h: HistoryGame[] = [];
    while (h.length < 16) h.push(planNext({ history: h, available: players, fixedPairs, seed: "p" })[0]);
    for (const g of h)
      for (const [a, b] of fixedPairs) {
        const all = [...g.team1, ...g.team2];
        expect(all.includes(a)).toBe(all.includes(b));
        if (all.includes(a)) expect(g.team1.includes(a)).toBe(g.team1.includes(b));
      }
    expect(rotationMetrics(h, players).gamesSpread).toBeLessThanOrEqual(1);
  });

  it("a pair splits normally when one of them isn't available", () => {
    const g = planNext({ history: [], available: ["A", "C", "D", "E", "F"], fixedPairs: [["A", "B"]] });
    expect(g).toHaveLength(3);
  });

  it("games-per-person limit: everyone reaches it, then planning stops", () => {
    const players = ids(6);
    const h: HistoryGame[] = [];
    for (let i = 0; i < 20; i++) {
      const [g] = planNext({ history: h, available: players, cap: 3, seed: "c" });
      if (!g) break;
      h.push(g);
    }
    const counts = players.map((p) => h.filter((g) => [...g.team1, ...g.team2].includes(p)).length);
    expect(Math.min(...counts)).toBe(3);
    expect(Math.max(...counts)).toBeLessThanOrEqual(4);
    expect(h.length).toBe(5); // 6 people × 3 games = 18 spots → 5 games of 4
    expect(planNext({ history: h, available: players, cap: 3 })).toEqual([]);
  });
});
