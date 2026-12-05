"use client";

import { useEffect, type ButtonHTMLAttributes, type ReactNode } from "react";

type Variant = "primary" | "dark" | "ghost" | "outline" | "danger";

export function Button({
  variant = "outline",
  size = "md",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" | "lg" }) {
  const v: Record<Variant, string> = {
    primary: "bg-lime text-ink hover:bg-lime-deep active:bg-lime-deep shadow-[0_1px_0_rgba(0,0,0,0.15)]",
    dark: "bg-ink text-white hover:bg-black",
    ghost: "bg-transparent text-ink hover:bg-black/5",
    outline: "bg-card text-ink border border-line hover:border-ink/30",
    danger: "bg-card text-red-700 border border-red-200 hover:bg-red-50",
  };
  const s = { sm: "h-9 px-3 text-sm", md: "h-11 px-4 text-[15px]", lg: "h-14 px-5 text-base" }[size];
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors disabled:opacity-40 disabled:pointer-events-none ${v[variant]} ${s} ${className}`}
    />
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl bg-card border border-line ${className}`}>{children}</div>;
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between px-1 mb-2 mt-6">
      <h2 className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted">{children}</h2>
      {right}
    </div>
  );
}

export function Pill({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "lime" | "court" | "amber" | "blue" | "gray" }) {
  const t = {
    neutral: "bg-black/5 text-ink",
    lime: "bg-lime text-ink",
    court: "bg-court text-white",
    amber: "bg-amber-100 text-amber-900",
    blue: "bg-blue-100 text-blue-900",
    gray: "bg-gray-100 text-gray-500",
  }[tone];
  return <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${t}`}>{children}</span>;
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={title}>
      <button aria-label="Close" className="absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="relative w-full max-w-md max-h-[88vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-paper p-5 pb-8 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold">{title}</h3>
          <button onClick={onClose} className="h-9 w-9 rounded-full hover:bg-black/5 text-xl leading-none" aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Toast({ message, onClose }: { message: string | null; onClose: () => void }) {
  useEffect(() => {
    if (!message) return;
    const t = setTimeout(onClose, 4000);
    return () => clearTimeout(t);
  }, [message, onClose]);
  if (!message) return null;
  return (
    <div className="fixed bottom-24 inset-x-0 z-50 flex justify-center px-4 pointer-events-none">
      <div className="pointer-events-auto rounded-xl bg-ink text-white text-sm px-4 py-3 shadow-lg max-w-sm">{message}</div>
    </div>
  );
}
