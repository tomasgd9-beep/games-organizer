"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useMemo, useState } from "react";
import useSWR from "swr";
import { useSession } from "@/lib/client/useSession";
import type { Command } from "@/lib/domain/commands";
import {
  activePlayers,
  courtsFull,
  gamePlayers,
  inLine,
  limitStatus,
  partnerOf,
  playerStates,
  presentPlayers,
  playingGames,
  standings,
  type Game,
  type SessionView,
} from "@/lib/domain/session";
import { presetById } from "@/lib/presets";
import { Button, Card, Pill, SectionTitle, Sheet, Toast } from "@/components/ui";

type Send = (c: Command) => Promise<boolean>;
type Tab = "play" | "players" | "standings" | "games";

export default function SessionScreen() {
  const { code } = useParams<{ code: string }>();
  const { view, error, send, busy, notice, clearNotice } = useSession(code);
  const [tab, setTab] = useState<Tab>("play");

  if (error?.message === "not-found")
    return (
      <main className="mx-auto max-w-md p-6">
        <h1 className="text-xl font-bold">Session not found</h1>
        <p className="text-muted mt-1">Check the code: {code}</p>
        <Link href="/" className="mt-4 inline-block font-semibold underline">
          Back home
        </Link>
      </main>
    );
  if (!view) return <main className="mx-auto max-w-md p-6 text-muted">Loading…</main>;

  return (
    <main className="mx-auto max-w-md px-4 pb-28">
      <Header view={view} />
      {tab === "play" && <PlayTab view={view} send={send} busy={busy} goPlayers={() => setTab("players")} />}
      {tab === "players" && <PlayersTab view={view} send={send} busy={busy} />}
      {tab === "standings" && <StandingsTab view={view} />}
      {tab === "games" && <GamesTab view={view} send={send} busy={busy} />}
      <TabBar tab={tab} setTab={setTab} view={view} />
      <Toast message={notice} onClose={clearNotice} />
    </main>
  );
}

// ─── helpers ────────────────────────────────────────────────────────────────

function useNames(view: SessionView) {
  return useMemo(() => new Map(view.players.map((p) => [p.id, p.name])), [view.players]);
}

function TeamNames({ ids, names, className = "" }: { ids: string[]; names: Map<string, string>; className?: string }) {
  return <span className={className}>{ids.map((id) => names.get(id) ?? "?").join(" & ")}</span>;
}

function Matchup({ team1, team2, names, big = false }: { team1: string[]; team2: string[]; names: Map<string, string>; big?: boolean }) {
  if (big)
    return (
      <div className="space-y-1.5 text-xl font-bold leading-tight">
        <div className="flex items-center gap-2.5">
          <span className="h-3 w-3 shrink-0 rounded-full bg-team-a" />
          <TeamNames ids={team1} names={names} />
        </div>
        <div className="pl-[22px] text-[11px] font-black text-muted tracking-widest">VS</div>
        <div className="flex items-center gap-2.5">
          <span className="h-3 w-3 shrink-0 rounded-full bg-team-b" />
          <TeamNames ids={team2} names={names} />
        </div>
      </div>
    );
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-[15px] font-bold leading-tight">
      <div className="flex items-center gap-2 min-w-0">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-team-a" />
        <TeamNames ids={team1} names={names} className="truncate" />
      </div>
      <span className="text-[11px] font-black text-muted tracking-widest">VS</span>
      <div className="flex items-center gap-2 justify-end min-w-0 text-right">
        <TeamNames ids={team2} names={names} className="truncate" />
        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-team-b" />
      </div>
    </div>
  );
}

function Header({ view }: { view: SessionView }) {
  const preset = presetById(view.session.preset);
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) await navigator.share({ title: view.session.name, url });
      else {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }
    } catch {
      /* cancelled */
    }
  };
  return (
    <header className="pt-5 pb-1 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <Link href="/" className="text-[11px] font-bold uppercase tracking-[0.16em] text-court">
          {preset.emoji} Games Organizer
        </Link>
        <h1 className="text-2xl font-black tracking-tight truncate">{view.session.name}</h1>
        <div className="text-xs text-muted">
          {view.session.code} · {view.session.format}
          {view.session.courts > 1 ? ` · ${view.session.courts} ${preset.courtWord}s` : ""}
        </div>
      </div>
      <Button size="sm" onClick={share}>
        {copied ? "Copied" : "Share"}
      </Button>
    </header>
  );
}

function TabBar({ tab, setTab, view }: { tab: Tab; setTab: (t: Tab) => void; view: SessionView }) {
  const items: [Tab, string, string][] = [
    ["play", "Play", "▶"],
    ["players", `Players (${presentPlayers(view).length})`, "◎"],
    ["standings", "Standings", "≡"],
    ["games", "Games", "⟲"],
  ];
  return (
    <nav className="fixed bottom-0 inset-x-0 z-40 border-t border-line bg-paper/95 backdrop-blur">
      <div className="mx-auto max-w-md grid grid-cols-4 pb-[env(safe-area-inset-bottom)]">
        {items.map(([id, label, icon]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`h-16 flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${tab === id ? "text-ink" : "text-muted"}`}
          >
            <span className={`text-base leading-none ${tab === id ? "text-court" : ""}`}>{icon}</span>
            {label}
            {tab === id && <span className="h-0.5 w-6 rounded-full bg-court" />}
          </button>
        ))}
      </div>
    </nav>
  );
}

// ─── score entry ────────────────────────────────────────────────────────────

function ScoreEntry({
  game,
  names,
  onSave,
  busy,
  saveLabel = "Save result",
}: {
  game: Pick<Game, "team1" | "team2" | "score1" | "score2">;
  names: Map<string, string>;
  onSave: (s: { score1: number | null; score2: number | null; draw?: boolean }) => void;
  busy: boolean;
  saveLabel?: string;
}) {
  const [s1, setS1] = useState(game.score1?.toString() ?? "");
  const [s2, setS2] = useState(game.score2?.toString() ?? "");
  const n1 = s1 === "" ? null : Number(s1);
  const n2 = s2 === "" ? null : Number(s2);
  const clean = (v: string) => v.replace(/[^0-9]/g, "").slice(0, 3);
  return (
    <div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3">
        <label className="flex flex-col gap-2 min-w-0">
          <span className="flex items-center gap-2 font-bold leading-tight">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-team-a" />
            <TeamNames ids={game.team1} names={names} />
          </span>
          <input
            type="number"
            inputMode="numeric"
            value={s1}
            onChange={(e) => setS1(clean(e.target.value))}
            className="h-14 w-full rounded-xl border border-line bg-paper text-center text-2xl font-black tabular-nums"
            placeholder="–"
            aria-label="score side A"
          />
        </label>
        <span className="pb-4 text-[11px] font-black text-muted tracking-widest">VS</span>
        <label className="flex flex-col gap-2 min-w-0 text-right">
          <span className="flex items-center justify-end gap-2 font-bold leading-tight">
            <TeamNames ids={game.team2} names={names} />
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-team-b" />
          </span>
          <input
            type="number"
            inputMode="numeric"
            value={s2}
            onChange={(e) => setS2(clean(e.target.value))}
            className="h-14 w-full rounded-xl border border-line bg-paper text-center text-2xl font-black tabular-nums"
            placeholder="–"
            aria-label="score side B"
          />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-2 pt-3">
        <Button variant="dark" disabled={busy || n1 == null || n2 == null} onClick={() => onSave({ score1: n1, score2: n2 })}>
          {saveLabel}
        </Button>
        <Button disabled={busy} onClick={() => onSave({ score1: n1, score2: n2, draw: true })}>
          Call it a draw
        </Button>
      </div>
    </div>
  );
}

// ─── play tab ───────────────────────────────────────────────────────────────

function PlayTab({ view, send, busy, goPlayers }: { view: SessionView; send: Send; busy: boolean; goPlayers: () => void }) {
  const names = useNames(view);
  const playing = playingGames(view);
  const forecast = view.forecast?.games ?? [];
  const next = forecast[0];
  const full = courtsFull(view);
  const [editing, setEditing] = useState(false);
  const [voiding, setVoiding] = useState<string | null>(null);
  const line = inLine(view);
  const skipping = activePlayers(view).filter((p) => p.skipNext);
  const priority = activePlayers(view).filter((p) => p.playNext && !p.skipNext);
  const courtWord = presetById(view.session.preset).courtWord;
  const limit = limitStatus(view);

  return (
    <>
      {limit && !limit.complete && (
        <p className="mt-4 rounded-xl bg-court/10 text-court text-sm font-semibold px-3 py-2">
          {limit.type === "perPlayer"
            ? `${limit.n} games each · ${limit.remaining} ${limit.remaining === 1 ? "person" : "people"} still to get there`
            : `${limit.n - limit.remaining} of ${limit.n} games started`}
        </p>
      )}
      {limit?.complete && (
        <Card className="mt-4 p-5 text-center border-court/40">
          <div className="text-3xl">🏁</div>
          <p className="mt-1 text-lg font-black">Session complete</p>
          <p className="text-sm text-muted">
            {limit.type === "perPlayer" ? `Everyone has played ${limit.n} games.` : `All ${limit.n} games played.`}
          </p>
          <Button className="mt-3" disabled={busy} onClick={() => send({ type: "updateSession", gameLimit: null })}>
            Keep playing
          </Button>
        </Card>
      )}
      {playing.length > 0 && <SectionTitle>On {courtWord}</SectionTitle>}
      <div className="space-y-3">
        {playing.map((g) => (
          <Card key={g.id} className="p-4 border-court/30">
            <div className="flex items-center justify-between mb-3">
              <Pill tone="court">{view.session.courts > 1 ? `${courtWord} ${g.court}` : "Playing now"}</Pill>
              <button className="text-xs text-muted underline" onClick={() => setVoiding(g.id)}>
                Cancel game
              </button>
            </div>
            <ScoreEntry
              key={g.id}
              game={g}
              names={names}
              busy={busy}
              onSave={(s) => send({ type: "finishGame", gameId: g.id, ...s })}
            />
          </Card>
        ))}
      </div>

      <SectionTitle right={view.session.nextOverride ? <Pill tone="amber">Picked by hand</Pill> : undefined}>Next up</SectionTitle>
      {next ? (
        <Card className="p-4">
          <Matchup team1={next.team1} team2={next.team2} names={names} big />
          {next.resting.length > 0 && (
            <p className="mt-3 text-sm text-muted">
              Resting: <TeamNames ids={next.resting} names={names} className="text-ink font-medium" />
            </p>
          )}
          <div className="mt-4 grid grid-cols-[1fr_auto_auto] gap-2">
            <Button variant="primary" size="lg" disabled={busy || full} onClick={() => send({ type: "startGame", team1: next.team1, team2: next.team2 })}>
              {full ? "Court busy" : "Start game"}
            </Button>
            <Button size="lg" disabled={busy || !!view.session.nextOverride} onClick={() => send({ type: "reroll" })} title="Shuffle">
              Shuffle
            </Button>
            <Button size="lg" disabled={busy} onClick={() => setEditing(true)}>
              Edit
            </Button>
          </div>
          {full && <p className="mt-2 text-xs text-muted">Finish the game on court to start this one.</p>}
          {view.session.nextOverride && (
            <button className="mt-3 text-sm font-semibold underline underline-offset-4" onClick={() => send({ type: "clearNext" })}>
              Let the app pick again
            </button>
          )}
        </Card>
      ) : limit?.complete || (limit && playing.length > 0 && forecast.length === 0) ? null : (
        <Card className="p-5 text-center">
          <p className="font-semibold">Not enough people for a game</p>
          <Button className="mt-3" onClick={goPlayers}>
            Add players
          </Button>
        </Card>
      )}

      {(skipping.length > 0 || priority.length > 0 || line.length > 0) && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {skipping.map((p) => (
            <Pill key={p.id} tone="amber">
              {p.name} skips next
            </Pill>
          ))}
          {priority.map((p) => (
            <Pill key={p.id} tone="lime">
              {p.name} plays next
            </Pill>
          ))}
          {line.map((p) => (
            <Pill key={p.id} tone="blue">
              {p.name} in line · {p.waitFor.filter((id) => view.players.find((x) => x.id === id)?.status === "active").length} ahead
            </Pill>
          ))}
        </div>
      )}

      {forecast.length > 1 && (
        <>
          <SectionTitle right={<span className="text-[11px] text-muted">updates as things change</span>}>Then</SectionTitle>
          <Card className="divide-y divide-line">
            {forecast.slice(1).map((g, i) => (
              <div key={i} className="px-4 py-3 flex items-center gap-3">
                <span className="text-xs font-bold text-muted w-4">{i + 2}</span>
                <div className="flex-1 min-w-0">
                  <Matchup team1={g.team1} team2={g.team2} names={names} />
                </div>
              </div>
            ))}
          </Card>
        </>
      )}

      <div className="mt-6 grid grid-cols-2 gap-2">
        <Button onClick={() => setEditing(true)} disabled={busy}>
          Custom game
        </Button>
        <Button onClick={goPlayers}>Players & arrivals</Button>
      </div>

      <LineupEditor
        open={editing}
        onClose={() => setEditing(false)}
        view={view}
        initial={next}
        send={send}
        busy={busy}
      />
      <Sheet open={!!voiding} onClose={() => setVoiding(null)} title="Cancel this game?">
        <p className="text-sm text-muted">It won’t count for anyone, and the next games will be re-planned.</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          <Button onClick={() => setVoiding(null)}>Keep it</Button>
          <Button
            variant="danger"
            onClick={async () => {
              if (voiding && (await send({ type: "voidGame", gameId: voiding }))) setVoiding(null);
            }}
          >
            Cancel game
          </Button>
        </div>
      </Sheet>
    </>
  );
}

// ─── custom game / edit next ────────────────────────────────────────────────

function LineupEditor({
  open,
  onClose,
  view,
  initial,
  send,
  busy,
}: {
  open: boolean;
  onClose: () => void;
  view: SessionView;
  initial?: { team1: string[]; team2: string[] };
  send: Send;
  busy: boolean;
}) {
  if (!open) return null;
  return <LineupEditorBody onClose={onClose} view={view} initial={initial} send={send} busy={busy} />;
}

function Slot({ team, color, label, clear, names }: { team: string[]; color: string; label: string; clear: () => void; names: Map<string, string> }) {
  return (
    <div className="rounded-xl border border-line bg-card p-3 min-h-[72px]">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted">
          <span className={`h-2 w-2 rounded-full ${color}`} />
          {label}
        </span>
        {team.length > 0 && (
          <button className="text-xs text-muted" onClick={clear}>
            clear
          </button>
        )}
      </div>
      <div className="mt-1 font-bold">{team.length ? team.map((id) => names.get(id)).join(" & ") : <span className="text-muted font-normal">tap players</span>}</div>
    </div>
  );
}

function LineupEditorBody({
  onClose,
  view,
  initial,
  send,
  busy,
}: {
  onClose: () => void;
  view: SessionView;
  initial?: { team1: string[]; team2: string[] };
  send: Send;
  busy: boolean;
}) {
  const [a, setA] = useState<string[]>(initial?.team1 ?? []);
  const [b, setB] = useState<string[]>(initial?.team2 ?? []);
  const states = playerStates(view);
  const people = activePlayers(view);
  const full = courtsFull(view);
  const place = (id: string) => {
    if (a.includes(id)) return setA(a.filter((x) => x !== id));
    if (b.includes(id)) return setB(b.filter((x) => x !== id));
    if (a.length < 2 && (a.length <= b.length || b.length >= 2)) return setA([...a, id]);
    if (b.length < 2) return setB([...b, id]);
  };
  const valid = a.length >= 1 && b.length >= 1;
  const names = new Map(view.players.map((p) => [p.id, p.name]));
  return (
    <Sheet open onClose={onClose} title="Change the next game">
      {initial && !view.session.nextOverride && (
        <>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted mb-2">Skip someone</p>
          <div className="flex flex-wrap gap-2">
            {[...initial.team1, ...initial.team2].map((id) => (
              <button
                key={id}
                disabled={busy}
                onClick={async () => {
                  if (await send({ type: "setSkip", playerId: id, value: true })) onClose();
                }}
                className="rounded-full border border-line bg-card px-3 py-2 text-sm font-semibold active:bg-black/5"
              >
                Skip {names.get(id)}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-muted">The app fills their spot. They play first in the game after.</p>
          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted mt-5 mb-2">Or pick the game yourself</p>
        </>
      )}
      <p className="text-sm text-muted mb-3">Any shape works: 2v2, 2v1 or 1v1. It counts like any other game. Anyone left out plays first in the game after.</p>
      <div className="grid grid-cols-2 gap-2">
        <Slot team={a} color="bg-team-a" label="Side A" clear={() => setA([])} names={names} />
        <Slot team={b} color="bg-team-b" label="Side B" clear={() => setB([])} names={names} />
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {people.map((p) => {
          const inA = a.includes(p.id);
          const inB = b.includes(p.id);
          const st = states.get(p.id);
          return (
            <button
              key={p.id}
              onClick={() => place(p.id)}
              className={`rounded-full px-3 py-2 text-sm font-semibold border ${
                inA ? "bg-team-a text-white border-team-a" : inB ? "bg-team-b text-white border-team-b" : "bg-card border-line"
              }`}
            >
              {p.name}
              {st === "playing" && !inA && !inB ? <span className="ml-1 text-[10px] text-muted">on court</span> : null}
              {st === "in-line" && !inA && !inB ? <span className="ml-1 text-[10px] text-muted">in line</span> : null}
            </button>
          );
        })}
      </div>
      <div className="mt-5 grid gap-2">
        {!full && (
          <Button
            variant="primary"
            size="lg"
            disabled={!valid || busy}
            onClick={async () => {
              if (await send({ type: "startGame", team1: a, team2: b })) onClose();
            }}
          >
            Start this game now
          </Button>
        )}
        <Button
          variant={full ? "primary" : "outline"}
          size="lg"
          disabled={!valid || busy}
          onClick={async () => {
            if (await send({ type: "setNext", team1: a, team2: b })) onClose();
          }}
        >
          Make it the next game
        </Button>
      </div>
    </Sheet>
  );
}

// ─── players tab ────────────────────────────────────────────────────────────

const rosterFetcher = (u: string) => fetch(u).then((r) => r.json());

function playerStats(view: SessionView, id: string) {
  const partners = new Map<string, number>();
  const faced = new Map<string, number>();
  for (const g of view.games) {
    if (g.status !== "done") continue;
    const mine = g.team1.includes(id) ? g.team1 : g.team2.includes(id) ? g.team2 : null;
    if (!mine) continue;
    const other = mine === g.team1 ? g.team2 : g.team1;
    for (const p of mine) if (p !== id) partners.set(p, (partners.get(p) ?? 0) + 1);
    for (const p of other) faced.set(p, (faced.get(p) ?? 0) + 1);
  }
  return { partners, faced };
}

function PlayersTab({ view, send, busy }: { view: SessionView; send: Send; busy: boolean }) {
  const states = playerStates(view);
  const { data: roster } = useSWR<{ id: string; name: string }[]>("/api/players", rosterFetcher);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [pairWith, setPairWith] = useState("");
  const names = useNames(view);
  const table = useMemo(() => new Map(standings(view).map((r, i) => [r.id, { ...r, place: i + 1 }])), [view]);
  const gamesBy = useMemo(() => {
    const m = new Map<string, number>();
    for (const g of view.games) if (g.status !== "void") for (const id of gamePlayers(g)) m.set(id, (m.get(id) ?? 0) + 1);
    return m;
  }, [view.games]);
  const here = presentPlayers(view);
  const gone = view.players.filter((p) => p.status === "left");
  const inSession = new Set(view.players.filter((p) => p.status !== "left").map((p) => p.name.toLowerCase()));
  const suggestions = (roster ?? []).filter((r) => !inSession.has(r.name.toLowerCase()));
  const sel = view.players.find((p) => p.id === selected);
  const selRow = sel ? table.get(sel.id) : undefined;
  const selStats = sel ? playerStats(view, sel.id) : null;
  const selPartner = sel ? partnerOf(view, sel.id) : null;
  const doubles = view.session.format === "doubles";
  const close = () => {
    setSelected(null);
    setPairWith("");
  };

  const label = (id: string) => {
    const p = view.players.find((x) => x.id === id)!;
    const st = states.get(id);
    if (st === "left") return <Pill tone="gray">Left</Pill>;
    if (st === "paused") return <Pill tone="gray">Paused</Pill>;
    if (st === "playing") return <Pill tone="court">On court</Pill>;
    if (p.skipNext) return <Pill tone="amber">Skips next</Pill>;
    if (st === "next") return <Pill tone="lime">Next game</Pill>;
    if (st === "in-line") return <Pill tone="blue">In line</Pill>;
    if (p.playNext) return <Pill tone="lime">Plays next</Pill>;
    return <Pill>Resting</Pill>;
  };
  const listNames = (m: Map<string, number>) =>
    [...m.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id, n]) => `${names.get(id)}${n > 1 ? ` ×${n}` : ""}`)
      .join(", ") || "—";

  return (
    <>
      <SectionTitle>Someone arrived?</SectionTitle>
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (name.trim() && (await send({ type: "addPlayer", name }))) setName("");
        }}
      >
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          list="roster"
          placeholder="Name"
          className="flex-1 h-12 rounded-xl border border-line bg-card px-3 text-base outline-none focus:border-ink/40"
          autoComplete="off"
        />
        <datalist id="roster">
          {suggestions.map((r) => (
            <option key={r.id} value={r.name} />
          ))}
        </datalist>
        <Button variant="dark" className="h-12" disabled={busy || !name.trim()}>
          Add
        </Button>
      </form>
      <p className="mt-2 text-xs text-muted px-1">New arrivals join the back of the line: they play once everyone already waiting has had a game.</p>

      <SectionTitle right={<span className="text-xs text-muted">tap for stats & options</span>}>Here ({here.length})</SectionTitle>
      <Card className="divide-y divide-line">
        {here.map((p) => {
          const partner = partnerOf(view, p.id);
          const row = table.get(p.id);
          return (
            <button key={p.id} onClick={() => setSelected(p.id)} className="w-full flex items-center gap-3 px-4 py-3 text-left">
              <span className="flex-1 min-w-0">
                <span className={`font-semibold ${p.status === "paused" ? "text-muted" : ""}`}>{p.name}</span>
                {partner && <span className="ml-1.5 text-xs text-muted">+ {names.get(partner)}</span>}
                <span className="block text-xs text-muted tabular-nums">
                  {gamesBy.get(p.id) ?? 0} {(gamesBy.get(p.id) ?? 0) === 1 ? "game" : "games"} · {row?.pts ?? 0} pts
                </span>
              </span>
              {label(p.id)}
            </button>
          );
        })}
      </Card>

      {gone.length > 0 && (
        <>
          <SectionTitle>Left</SectionTitle>
          <Card className="divide-y divide-line">
            {gone.map((p) => (
              <div key={p.id} className="flex items-center gap-3 px-4 py-3">
                <button onClick={() => setSelected(p.id)} className="flex-1 text-left font-semibold text-muted">
                  {p.name}
                </button>
                <Button size="sm" disabled={busy} onClick={() => send({ type: "addPlayer", name: p.name })}>
                  They’re back
                </Button>
              </div>
            ))}
          </Card>
        </>
      )}

      <Sheet open={!!sel} onClose={close} title={sel?.name ?? ""}>
        {sel && selRow && selStats && (
          <div className="grid gap-2">
            <div className="grid grid-cols-4 gap-2 text-center">
              {[
                [`#${selRow.place}`, "place"],
                [selRow.pts, "points"],
                [`${selRow.w}-${selRow.d}-${selRow.l}`, "W-D-L"],
                [selRow.diff > 0 ? `+${selRow.diff}` : selRow.diff, "+/−"],
              ].map(([v, l]) => (
                <div key={l as string} className="rounded-xl bg-card border border-line py-2">
                  <div className="text-lg font-black tabular-nums">{v}</div>
                  <div className="text-[10px] uppercase tracking-wider text-muted">{l}</div>
                </div>
              ))}
            </div>
            <div className="rounded-xl bg-card border border-line p-3 text-sm space-y-1 mb-2">
              <p>
                <span className="text-muted">Played</span> <b>{selRow.gp}</b> {selRow.gp === 1 ? "game" : "games"}
                {(gamesBy.get(sel.id) ?? 0) > selRow.gp ? ` (+1 on court)` : ""}
              </p>
              <p>
                <span className="text-muted">Partners ({selStats.partners.size}):</span> {listNames(selStats.partners)}
              </p>
              <p>
                <span className="text-muted">Faced ({selStats.faced.size}):</span> {listNames(selStats.faced)}
              </p>
            </div>

            {sel.status === "left" ? (
              <Button size="lg" variant="primary" disabled={busy} onClick={async () => (await send({ type: "addPlayer", name: sel.name })) && close()}>
                They’re back
              </Button>
            ) : sel.status === "paused" ? (
              <>
                <Button size="lg" variant="primary" disabled={busy} onClick={async () => (await send({ type: "pausePlayer", playerId: sel.id, value: false })) && close()}>
                  Resume
                </Button>
                <p className="text-xs text-muted -mt-1 mb-1 px-1">Back in the rotation right away. Games missed while paused aren’t owed.</p>
              </>
            ) : states.get(sel.id) === "playing" ? (
              <p className="text-sm text-muted">On court right now — options open up after this game.</p>
            ) : (
              <>
                <Button size="lg" disabled={busy} onClick={async () => (await send({ type: "setSkip", playerId: sel.id, value: !sel.skipNext })) && close()}>
                  {sel.skipNext ? "Undo skip" : "Skip my next turn"}
                </Button>
                <p className="text-xs text-muted -mt-1 mb-1 px-1">Rests now, plays first in the game after.</p>
                <Button size="lg" disabled={busy} onClick={async () => (await send({ type: "setPlayNext", playerId: sel.id, value: !sel.playNext })) && close()}>
                  {sel.playNext ? "Don’t prioritise next game" : "Put me in next game"}
                </Button>
                <p className="text-xs text-muted -mt-1 mb-1 px-1">{sel.playNext ? "They’re set to play first in the next game." : "Whoever loses their spot plays first in the game after."}</p>
                <Button size="lg" disabled={busy} onClick={async () => (await send({ type: "pausePlayer", playerId: sel.id, value: true })) && close()}>
                  Pause (taking a break)
                </Button>
                <p className="text-xs text-muted -mt-1 mb-1 px-1">Out of the rotation until resumed. No catch-up for games missed.</p>
              </>
            )}

            {doubles && sel.status !== "left" && (
              <div className="mt-2 rounded-xl border border-line bg-card p-3">
                <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted mb-2">Fixed partner</p>
                {selPartner ? (
                  <div className="flex items-center justify-between">
                    <span className="font-semibold">Always with {names.get(selPartner)}</span>
                    <Button size="sm" disabled={busy} onClick={() => send({ type: "clearPair", playerId: sel.id })}>
                      Unpair
                    </Button>
                  </div>
                ) : (
                  <div className="grid grid-cols-[1fr_auto] gap-2">
                    <select value={pairWith} onChange={(e) => setPairWith(e.target.value)} className="h-10 rounded-lg border border-line bg-paper px-2 text-sm">
                      <option value="">Pick a partner…</option>
                      {here
                        .filter((p) => p.id !== sel.id && !partnerOf(view, p.id))
                        .map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                    </select>
                    <Button size="sm" className="h-10" disabled={busy || !pairWith} onClick={async () => (await send({ type: "setPair", a: sel.id, b: pairWith })) && setPairWith("")}>
                      Pair
                    </Button>
                  </div>
                )}
              </div>
            )}

            {sel.status !== "left" && (
              <>
                <Button
                  variant="danger"
                  size="lg"
                  className="mt-2"
                  disabled={busy || states.get(sel.id) === "playing"}
                  onClick={async () => (await send({ type: "removePlayer", playerId: sel.id })) && close()}
                >
                  Remove from session
                </Button>
                <p className="text-xs text-muted px-1">For good. Results stay in the standings; if they come back they join the back of the line.</p>
              </>
            )}
          </div>
        )}
      </Sheet>
    </>
  );
}

// ─── standings ──────────────────────────────────────────────────────────────

function StandingsTab({ view }: { view: SessionView }) {
  const rows = standings(view);
  const { win, draw, loss } = view.session.scoring;
  return (
    <>
      <SectionTitle right={<span className="text-[11px] text-muted">W {win} · D {draw} · L {loss}</span>}>Standings</SectionTitle>
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-[11px] uppercase tracking-wider text-muted border-b border-line">
              <th className="py-2 pl-4 pr-2 text-left w-8">#</th>
              <th className="py-2 text-left">Player</th>
              <th className="py-2 text-right">Pts</th>
              <th className="py-2 text-right">GP</th>
              <th className="py-2 text-center">W-D-L</th>
              <th className="py-2 pr-4 text-right">+/−</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className={`border-b border-line last:border-0 ${r.status === "left" ? "text-muted" : ""}`}>
                <td className="py-2.5 pl-4 pr-2 font-bold tabular-nums text-muted">{i + 1}</td>
                <td className="py-2.5 font-semibold">{r.name}</td>
                <td className="py-2.5 text-right font-black tabular-nums">{r.pts}</td>
                <td className="py-2.5 text-right tabular-nums">{r.gp}</td>
                <td className="py-2.5 text-center tabular-nums text-muted">
                  {r.w}-{r.d}-{r.l}
                </td>
                <td className="py-2.5 pr-4 text-right tabular-nums">{r.diff > 0 ? `+${r.diff}` : r.diff}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <p className="mt-2 text-xs text-muted px-1">Ties: fewer games played → point difference → points scored → who arrived first.</p>
    </>
  );
}

// ─── games history ──────────────────────────────────────────────────────────

function GamesTab({ view, send, busy }: { view: SessionView; send: Send; busy: boolean }) {
  const names = useNames(view);
  const list = [...view.games].filter((g) => g.status !== "playing").sort((a, b) => b.seq - a.seq);
  const [editing, setEditing] = useState<Game | null>(null);
  return (
    <>
      <SectionTitle right={<span className="text-xs text-muted">tap to fix a score</span>}>Played ({list.filter((g) => g.status === "done").length})</SectionTitle>
      {list.length === 0 && <p className="text-muted text-sm px-1">No finished games yet.</p>}
      <Card className="divide-y divide-line">
        {list.map((g) => (
          <button key={g.id} onClick={() => g.status === "done" && setEditing(g)} className={`w-full px-4 py-3 text-left ${g.status === "void" ? "opacity-40" : ""}`}>
            <div className="flex items-center justify-between text-[11px] text-muted mb-1">
              <span>
                Game {g.seq}
                {g.origin === "custom" ? " · picked by hand" : ""}
                {g.status === "void" ? " · cancelled" : ""}
              </span>
              {g.result === "draw" && <Pill>Draw</Pill>}
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-[15px]">
              <TeamNames ids={g.team1} names={names} className={`truncate ${g.result === "team1" ? "font-bold" : ""}`} />
              <span className="font-mono font-bold tabular-nums">
                {g.score1 ?? "–"} : {g.score2 ?? "–"}
              </span>
              <TeamNames ids={g.team2} names={names} className={`truncate text-right ${g.result === "team2" ? "font-bold" : ""}`} />
            </div>
          </button>
        ))}
      </Card>
      <Sheet open={!!editing} onClose={() => setEditing(null)} title={editing ? `Game ${editing.seq}` : ""}>
        {editing && (
          <>
            <ScoreEntry
              game={editing}
              names={names}
              busy={busy}
              saveLabel="Update score"
              onSave={async (s) => (await send({ type: "editGame", gameId: editing.id, ...s })) && setEditing(null)}
            />
            <button
              className="mt-5 w-full text-sm font-semibold text-red-700"
              onClick={async () => (await send({ type: "voidGame", gameId: editing.id })) && setEditing(null)}
            >
              Remove this game (won’t count for anyone)
            </button>
          </>
        )}
      </Sheet>
    </>
  );
}
