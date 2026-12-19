import type { ReactNode } from "react";

export type Tone = "good" | "neutral" | "info" | "warn";

const TONES: Record<Tone, string> = {
  good: "bg-green-100 text-green-900",
  neutral: "bg-stone-200 text-stone-800",
  info: "bg-sky-100 text-sky-900",
  warn: "bg-amber-100 text-amber-900",
};

export default function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return <span className={`inline-block rounded px-2 py-0.5 text-xs font-medium ${TONES[tone]}`}>{children}</span>;
}
