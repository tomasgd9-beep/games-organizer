"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import useSWR from "swr";
import { presetById } from "@/lib/presets";
import { Button, SectionTitle } from "@/components/ui";

const fetcher = (u: string) => fetch(u).then((r) => r.json());
const key = (n: string) => n.trim().replace(/\s+/g, " ").toLowerCase();

export default function NewSession() {
  const params = useSearchParams();
  const preset = presetById(params.get("preset") ?? "badminton");
  const router = useRouter();
  const { data: roster } = useSWR<{ id: string; name: string }[]>("/api/players", fetcher);

  const [here, setHere] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [format, setFormat] = useState(preset.format);
  const [courts, setCourts] = useState(preset.courts);
  const [scoring, setScoring] = useState({ win: 3, draw: 1, loss: 0 });
  const [showMore, setShowMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const hereKeys = useMemo(() => new Set(here.map(key)), [here]);
  const toggle = (name: string) => setHere((h) => (hereKeys.has(key(name)) ? h.filter((x) => key(x) !== key(name)) : [...h, name]));
  const addDraft = () => {
    const n = draft.trim().replace(/\s+/g, " ");
    if (!n) return;
    if (!hereKeys.has(key(n))) setHere((h) => [...h, n]);
    setDraft("");
  };

  const min = format === "singles" ? 2 : 3;
  const start = async () => {
    setSaving(true);
    setError(null);
    const res = await fetch("/api/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ preset: preset.id, format, courts, scoring, players: here }),
    });
    const body = await res.json();
    if (!res.ok) {
      setError(body.error ?? "Couldn't start");
      setSaving(false);
      return;
    }
    router.push(`/${body.code}`);
  };

  const suggestions = (roster ?? []).filter((p) => !hereKeys.has(key(p.name)));
  const matching = draft.trim() ? suggestions.filter((p) => key(p.name).includes(key(draft))).slice(0, 6) : [];

  return (
    <main className="mx-auto max-w-md px-4 pb-32">
      <header className="pt-6 pb-2 flex items-center gap-3">
        <Link href="/" className="h-9 w-9 grid place-items-center rounded-full hover:bg-black/5" aria-label="Back">
          ‹
        </Link>
        <div>
          <div className="text-[11px] font-bold uppercase tracking-[0.16em] text-court">
            {preset.emoji} {preset.label}
          </div>
          <h1 className="text-2xl font-black tracking-tight">Who’s here?</h1>
        </div>
      </header>
      <p className="text-muted text-sm px-1">Tap people in the order they arrived. Late arrivals can be added during the session.</p>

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
            <button key={p.id} onClick={() => { toggle(p.name); setDraft(""); }} className="rounded-full border border-line bg-card px-3 py-1.5 text-sm font-medium">
              + {p.name}
            </button>
          ))}
        </div>
      )}

      {here.length > 0 && (
        <>
          <SectionTitle right={<span className="text-xs text-muted">{here.length} here</span>}>Here now · arrival order</SectionTitle>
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
          <SectionTitle>{preset.courtWord}s at the same time</SectionTitle>
          <div className="flex items-center gap-3">
            <Button size="md" onClick={() => setCourts((c) => Math.max(1, c - 1))} aria-label="Fewer">−</Button>
            <span className="w-8 text-center text-xl font-bold tabular-nums">{courts}</span>
            <Button size="md" onClick={() => setCourts((c) => Math.min(20, c + 1))} aria-label="More">+</Button>
          </div>
        </>
      )}

      <button onClick={() => setShowMore((s) => !s)} className="mt-6 text-sm font-semibold text-muted underline underline-offset-4">
        {showMore ? "Hide scoring" : "Scoring: win 3 · draw 1 · loss 0"}
      </button>
      {showMore && (
        <div className="mt-3 grid grid-cols-3 gap-2">
          {(["win", "draw", "loss"] as const).map((k) => (
            <label key={k} className="text-xs font-semibold text-muted capitalize">
              {k}
              <input
                type="number"
                inputMode="numeric"
                value={scoring[k]}
                onChange={(e) => setScoring((s) => ({ ...s, [k]: Number(e.target.value) || 0 }))}
                className="mt-1 w-full h-11 rounded-xl border border-line bg-card px-3 text-base text-ink"
              />
            </label>
          ))}
        </div>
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
