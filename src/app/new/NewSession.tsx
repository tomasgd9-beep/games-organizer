"use client";

import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import useSWR from "swr";
import { presetById, type Preset } from "@/lib/presets";
import { Button, Card, SectionTitle } from "@/components/ui";

const fetcher = (u: string) => fetch(u).then((r) => r.json());
const key = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();

type LimitType = "none" | "perPlayer" | "total";

function Stepper({ value, set, min = 1, max = 99, label }: { value: number; set: (n: number) => void; min?: number; max?: number; label?: string }) {
  return (
    <div className="flex items-center gap-3">
      <Button size="md" onClick={() => set(Math.max(min, value - 1))} aria-label={`fewer ${label ?? ""}`}>
        −
      </Button>
      <span className="w-10 text-center text-xl font-bold tabular-nums">{value}</span>
      <Button size="md" onClick={() => set(Math.min(max, value + 1))} aria-label={`more ${label ?? ""}`}>
        +
      </Button>
      {label && <span className="text-sm text-muted">{label}</span>}
    </div>
  );
}

/** Fresh form per preset: Next keeps page state between visits, so key it to avoid carrying one preset's settings into another. */
export default function NewSession() {
  const params = useSearchParams();
  const preset = presetById(params.get("preset") ?? "badminton");
  return <Setup key={preset.id} preset={preset} />;
}

function Setup({ preset }: { preset: Preset }) {
  const router = useRouter();
  const { data: roster } = useSWR<{ id: string; name: string }[]>("/api/players", fetcher);

  const [here, setHere] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [format, setFormat] = useState(preset.format);
  const [courts, setCourts] = useState(preset.courts);
  const [scoring, setScoring] = useState(preset.scoring);
  const [pairs, setPairs] = useState<[string, string][]>([]);
  const [pairA, setPairA] = useState("");
  const [pairB, setPairB] = useState("");
  const [limitType, setLimitType] = useState<LimitType>("none");
  const [perPlayer, setPerPlayer] = useState(3);
  const [totalGames, setTotalGames] = useState(10);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const hereKeys = useMemo(() => new Set(here.map(key)), [here]);
  const toggle = (name: string) => {
    if (hereKeys.has(key(name))) {
      setHere((h) => h.filter((x) => key(x) !== key(name)));
      setPairs((ps) => ps.filter(([a, b]) => key(a) !== key(name) && key(b) !== key(name)));
    } else setHere((h) => [...h, name]);
  };
  const addDraft = () => {
    const n = draft.trim().replace(/\s+/g, " ");
    if (!n) return;
    if (!hereKeys.has(key(n))) setHere((h) => [...h, n]);
    setDraft("");
  };

  const paired = new Set(pairs.flat().map(key));
  const unpaired = here.filter((n) => !paired.has(key(n)));
  const doubles = format === "doubles";
  const min = doubles ? 3 : 2;
  const gameLimit = limitType === "perPlayer" ? { type: "perPlayer", n: perPlayer } : limitType === "total" ? { type: "total", n: totalGames } : null;
  const onCourt = Math.min(courts, Math.max(1, Math.floor(here.length / (doubles ? 4 : 2)))) * (doubles ? 4 : 2);
  const resting = Math.max(0, here.length - onCourt);

  const start = async () => {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ preset: preset.id, format, courts, scoring, players: here, fixedPairs: doubles ? pairs : [], gameLimit }),
    });
    const body = await res.json();
    if (!res.ok) {
      setError(body.error ?? "Couldn't start");
      setSaving(false);
      return;
    }
    // Clear the form so coming back to "new" starts clean.
    setHere([]);
    setPairs([]);
    setLimitType("none");
    setScoring(preset.scoring);
    setFormat(preset.format);
    setCourts(preset.courts);
    setSaving(false);
    router.push(`/${body.code}`);
  };

  const suggestions = (roster ?? []).filter((p) => !hereKeys.has(key(p.name)));
  const matching = draft.trim() ? suggestions.filter((p) => key(p.name).includes(key(draft))).slice(0, 6) : [];

  return (
    <main className="mx-auto max-w-md px-4 pb-40">
      <header className="pt-6 pb-2 flex items-center gap-3">
        <Link href="/" className="h-9 w-9 grid place-items-center rounded-full hover:bg-black/5" aria-label="Back">
          <ChevronLeft size={20} />
        </Link>
        <div className="flex-1">
          <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-court">
            {preset.emoji} {preset.label}
          </div>
          <h1 className="text-2xl font-black tracking-tight">Who’s here?</h1>
        </div>
        <div className="text-right">
          <div className="text-3xl font-black tabular-nums leading-none">{here.length}</div>
          <div className="text-[11px] text-muted">players</div>
        </div>
      </header>
      <p className="text-muted text-sm px-1">Tap people in the order they arrived. You can add or remove people during the session.</p>

      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          addDraft();
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add a name"
          className="flex-1 h-12 rounded-xl border border-line bg-card px-3 text-base outline-none focus:border-ink/40"
          autoComplete="off"
        />
        <Button variant="dark" size="md" className="h-12" disabled={!draft.trim()}>
          Add
        </Button>
      </form>
      {matching.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {matching.map((p) => (
            <button
              key={p.id}
              onClick={() => {
                toggle(p.name);
                setDraft("");
              }}
              className="rounded-full border border-line bg-card px-3 py-1.5 text-sm font-medium"
            >
              + {p.name}
            </button>
          ))}
        </div>
      )}

      {here.length > 0 && (
        <>
          <SectionTitle>Here now · arrival order</SectionTitle>
          <ol className="flex flex-wrap gap-2">
            {here.map((n, i) => (
              <li key={key(n)}>
                <button onClick={() => toggle(n)} className="flex items-center gap-2 rounded-full bg-ink text-white pl-1.5 pr-3 py-1.5 text-sm font-semibold">
                  <span className="h-6 w-6 rounded-full bg-lime text-ink grid place-items-center text-xs">{i + 1}</span>
                  {n}
                  <span className="text-white/50">×</span>
                </button>
              </li>
            ))}
          </ol>
        </>
      )}

      {suggestions.length > 0 && (
        <>
          <SectionTitle>Regulars</SectionTitle>
          <div className="flex flex-wrap gap-2">
            {suggestions.slice(0, 40).map((p) => (
              <button key={p.id} onClick={() => toggle(p.name)} className="rounded-full border border-line bg-card px-3 py-1.5 text-sm font-medium active:bg-black/5">
                {p.name}
              </button>
            ))}
          </div>
        </>
      )}

      {preset.askSetup && (
        <>
          <SectionTitle>Format</SectionTitle>
          <div className="grid grid-cols-2 gap-2">
            {(["doubles", "singles"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFormat(f)}
                className={`h-11 rounded-xl border font-semibold capitalize ${format === f ? "bg-ink text-white border-ink" : "bg-card border-line"}`}
              >
                {f}
              </button>
            ))}
          </div>
          <SectionTitle>{preset.courtWord}s</SectionTitle>
          <Stepper value={courts} set={setCourts} max={20} label={`${preset.courtWord}${courts === 1 ? "" : "s"} at the same time`} />
        </>
      )}

      {doubles && here.length >= 4 && (
        <>
          <SectionTitle right={<span className="text-[11px] text-muted">optional</span>}>Fixed pairs</SectionTitle>
          <p className="text-xs text-muted px-1 -mt-1 mb-2">They always play together on the same side.</p>
          {pairs.length > 0 && (
            <div className="flex flex-wrap gap-2 mb-2">
              {pairs.map(([a, b]) => (
                <button
                  key={`${a}|${b}`}
                  onClick={() => setPairs((ps) => ps.filter(([x, y]) => !(x === a && y === b)))}
                  className="rounded-full bg-court text-white px-3 py-1.5 text-sm font-semibold"
                >
                  {a} + {b} <span className="text-white/60">×</span>
                </button>
              ))}
            </div>
          )}
          {unpaired.length >= 2 && (
            <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
              <select value={pairA} onChange={(e) => setPairA(e.target.value)} className="h-11 rounded-xl border border-line bg-card px-2 text-sm">
                <option value="">First…</option>
                {unpaired.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
              <select value={pairB} onChange={(e) => setPairB(e.target.value)} className="h-11 rounded-xl border border-line bg-card px-2 text-sm">
                <option value="">Second…</option>
                {unpaired
                  .filter((n) => n !== pairA)
                  .map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
              </select>
              <Button
                disabled={!pairA || !pairB || pairA === pairB}
                onClick={() => {
                  setPairs((ps) => [...ps, [pairA, pairB]]);
                  setPairA("");
                  setPairB("");
                }}
              >
                Pair
              </Button>
            </div>
          )}
        </>
      )}

      <SectionTitle>How long</SectionTitle>
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ["none", "Keep rotating"],
            ["perPlayer", "Games each"],
            ["total", "Total games"],
          ] as [LimitType, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setLimitType(id)}
            className={`h-11 rounded-xl border text-sm font-semibold ${limitType === id ? "bg-ink text-white border-ink" : "bg-card border-line"}`}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="mt-3 px-1">
        {limitType === "none" && <p className="text-xs text-muted">No end — the app keeps suggesting fair, fresh games until you stop.</p>}
        {limitType === "perPlayer" && <Stepper value={perPlayer} set={setPerPlayer} label="games for each person" />}
        {limitType === "total" && <Stepper value={totalGames} set={setTotalGames} max={200} label="games in total" />}
      </div>

      <SectionTitle>Points</SectionTitle>
      <div className="grid grid-cols-3 gap-2">
        {(["win", "draw", "loss"] as const).map((k) => (
          <label key={k} className="text-xs font-semibold text-muted capitalize">
            {k}
            <input
              type="number"
              inputMode="decimal"
              value={scoring[k]}
              onChange={(e) => setScoring((s) => ({ ...s, [k]: Number(e.target.value) || 0 }))}
              className="mt-1 w-full h-11 rounded-xl border border-line bg-card px-3 text-base text-ink"
            />
          </label>
        ))}
      </div>

      {here.length >= min && (
        <>
          <SectionTitle>Summary</SectionTitle>
          <Card className="p-4 text-sm space-y-1">
            <p>
              <b>{here.length} players</b> · {format} · {courts} {preset.courtWord}
              {courts === 1 ? "" : "s"}
            </p>
            <p className="text-muted">
              {onCourt} on {preset.courtWord}
              {courts === 1 ? "" : "s"}, {resting} resting each game
            </p>
            {doubles && pairs.length > 0 && (
              <p className="text-muted">
                Fixed: {pairs.map(([a, b]) => `${a} + ${b}`).join(", ")}
              </p>
            )}
            <p className="text-muted">
              {limitType === "none" ? "Keep rotating, no end" : limitType === "perPlayer" ? `Until everyone has played ${perPlayer} games` : `${totalGames} games in total`}
            </p>
            <p className="text-muted">
              Points: win {scoring.win} · draw {scoring.draw} · loss {scoring.loss}
            </p>
          </Card>
        </>
      )}

      <div className="fixed bottom-0 inset-x-0 bg-gradient-to-t from-paper via-paper to-transparent pt-6 pb-5 px-4">
        <div className="mx-auto max-w-md">
          {error && <p className="mb-2 text-sm text-red-700">{error}</p>}
          <Button variant="primary" size="lg" className="w-full" disabled={here.length < min || saving} onClick={start}>
            {saving ? "Starting…" : here.length < min ? `Add at least ${min} people` : `Start with ${here.length} people`}
          </Button>
        </div>
      </div>
    </main>
  );
}
