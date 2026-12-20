import type { ReactNode } from "react";

export type Tone = "good" | "neutral" | "info" | "warn";

const TONES: Record<Tone, string> = {
  good: "bg-emerald-400/15 text-emerald-200 ring-emerald-300/30",
  neutral: "bg-slate-400/15 text-slate-200 ring-slate-300/25",
  info: "bg-sky-400/15 text-sky-200 ring-sky-300/30",
  warn: "bg-amber-400/15 text-amber-200 ring-amber-300/35",
};

export default function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${TONES[tone]}`}>
      {children}
    </span>
  );
}
