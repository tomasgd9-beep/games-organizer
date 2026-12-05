"use client";

import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import useSWR from "swr";
import { PRESETS } from "@/lib/presets";
import { Card, SectionTitle } from "@/components/ui";

const fetcher = (u: string) => fetch(u).then((r) => r.json());

export default function Home() {
  const { data: recent } = useSWR<{ code: string; name: string; updatedAt: string }[]>("/api/sessions", fetcher);
  const [code, setCode] = useState("");
  const router = useRouter();
  const [badminton, ...others] = PRESETS;

  return (
    <main className="mx-auto max-w-md px-4 pb-16">
      <header className="pt-10 pb-6">
        <div className="text-[11px] font-bold uppercase tracking-[0.18em] text-court">Games Organizer</div>
        <h1 className="mt-2 text-3xl font-black leading-tight tracking-tight">
          Fair rotations.
          <br />
          Fresh matchups.
        </h1>
        <p className="mt-2 text-muted text-[15px]">Tell it who’s here. It works out who plays next — and re-plans every time something changes.</p>
      </header>

      <Link
        href={`/new?preset=${badminton.id}`}
        className="flex items-center justify-between rounded-2xl bg-court text-white p-5 shadow-sm active:scale-[0.99] transition"
      >
        <div>
          <div className="text-2xl">{badminton.emoji}</div>
          <div className="mt-1 text-xl font-bold">Start badminton</div>
          <div className="text-white/70 text-sm">1 court · doubles · just pick who’s here</div>
        </div>
        <span className="h-12 w-12 shrink-0 rounded-full bg-lime text-ink grid place-items-center">
          <ArrowRight size={22} strokeWidth={2.5} />
        </span>
      </Link>

      <div className="mt-3 grid grid-cols-2 gap-3">
        {others.map((p) => (
          <Link key={p.id} href={`/new?preset=${p.id}`} className="rounded-2xl bg-card border border-line p-4 active:scale-[0.99] transition">
            <div className="text-xl">{p.emoji}</div>
            <div className="mt-1 font-semibold text-[15px]">{p.label}</div>
          </Link>
        ))}
      </div>

      <SectionTitle>Join with a code</SectionTitle>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) router.push(`/${code.trim().toLowerCase()}`);
        }}
        className="flex gap-2"
      >
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder="e.g. badminton-dec5-x7k"
          className="flex-1 h-11 rounded-xl border border-line bg-card px-3 text-[15px] outline-none focus:border-ink/40"
          autoCapitalize="none"
        />
        <button className="h-11 px-4 rounded-xl bg-ink text-white font-semibold">Go</button>
      </form>

      {recent && recent.length > 0 && (
        <>
          <SectionTitle>Recent sessions</SectionTitle>
          <Card className="divide-y divide-line">
            {recent.map((s) => (
              <Link key={s.code} href={`/${s.code}`} className="flex items-center justify-between px-4 py-3">
                <div>
                  <div className="font-semibold text-[15px]">{s.name}</div>
                  <div className="text-xs text-muted">{s.code}</div>
                </div>
                <ChevronRight size={18} className="text-muted" />
              </Link>
            ))}
          </Card>
        </>
      )}
    </main>
  );
}
