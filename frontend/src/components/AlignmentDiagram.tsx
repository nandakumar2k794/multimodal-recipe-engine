import type { ReactNode } from "react";

/**
 * Decorative hero illustration: speech (waveform), video (film frames) and the recipe steps sharing one
 * clock, with a scan line sweeping across. It explains the product idea at a glance. Purely visual.
 */
const BARS = Array.from({ length: 64 }, (_, i) => {
  const h = 18 + Math.abs(Math.sin(i * 0.71) * Math.sin(i * 0.23 + 1)) * 82;
  return Math.round(h);
});

const FRAMES = [
  ["#2358b5", "#7db8f5"],
  ["#12295c", "#7db8f5"],
  ["#2358b5", "#dcefff"],
  ["#1a4698", "#7db8f5"],
  ["#12295c", "#dcefff"],
  ["#2358b5", "#7db8f5"],
  ["#1a4698", "#dcefff"],
  ["#12295c", "#7db8f5"],
];

const STEP_MARKS = [8, 30, 52, 76];

function Lane({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-3">
      <span className="label text-brand-light">{label}</span>
      {children}
    </div>
  );
}

export default function AlignmentDiagram({ className = "" }: { className?: string }) {
  return (
    <div className={`relative ${className}`} aria-hidden="true" data-testid="alignment-diagram">
      <div className="relative space-y-4 border border-white/15 bg-white/5 p-4 sm:p-5">
        <Lane label="Said">
          <div className="flex h-14 items-center gap-[3px]">
            {BARS.map((h, i) => (
              <span
                key={i}
                className={`w-full ${i % 9 === 0 ? "bg-white" : "bg-brand-light"}`}
                style={{ height: `${h}%`, opacity: i % 9 === 0 ? 1 : 0.75 }}
              />
            ))}
          </div>
        </Lane>

        <Lane label="Shown">
          <div className="film flex gap-2 py-[1.35rem]">
            {FRAMES.map(([bg, fg], i) => (
              <span key={i} className="relative block h-10 flex-1" style={{ background: bg }}>
                <span className="absolute bottom-1 left-1 h-3 w-5" style={{ background: fg, opacity: 0.9 }} />
                <span className="absolute right-1.5 top-1.5 h-2 w-2" style={{ background: fg, opacity: 0.6 }} />
              </span>
            ))}
          </div>
        </Lane>

        <Lane label="Recipe">
          <div className="relative h-12">
            <span className="absolute left-0 right-0 top-1/2 h-px bg-white/25" />
            {STEP_MARKS.map((left, i) => (
              <span
                key={left}
                className="absolute top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center bg-brand-light font-mono text-sm font-bold text-navy"
                style={{ left: `${left}%` }}
              >
                {i + 1}
              </span>
            ))}
            {STEP_MARKS.map((left) => (
              <span key={`b${left}`} className="absolute top-[calc(50%+1.1rem)] h-1.5 bg-white/60" style={{ left: `${left}%`, width: "14%" }} />
            ))}
          </div>
        </Lane>

        <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] gap-3">
          <span />
          <div className="label flex justify-between text-brand-light/80">
            <span>0:00</span>
            <span>5:00</span>
            <span>10:00</span>
          </div>
        </div>

        <div className="pointer-events-none absolute inset-y-3 left-[5.25rem] right-4 sm:left-[5.5rem] sm:right-5">
          <span className="scanline absolute inset-y-0 w-0.5 bg-white shadow-[0_0_14px_3px_rgba(125,184,245,0.8)]" />
        </div>
      </div>
    </div>
  );
}
