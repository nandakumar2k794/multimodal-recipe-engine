import type { ReactNode } from "react";

export type Tone = "good" | "neutral" | "info" | "warn";

const TONES: Record<Tone, string> = {
  good: "bg-ok-tint text-ok-dark border-[#a5d8b6]",
  neutral: "bg-[#eef3f8] text-ink border-line",
  info: "bg-brand-tint text-brand-dark border-[#a9cbea]",
  warn: "bg-warn-tint text-warn-dark border-warn-line",
};

/** Small square tag. Text is 12px monospaced caps, like the labels in the reference design. */
export default function Badge({ tone = "neutral", children }: { tone?: Tone; children: ReactNode }) {
  return (
    <span className={`label inline-flex items-center gap-1.5 border px-2 py-1 ${TONES[tone]}`}>{children}</span>
  );
}
