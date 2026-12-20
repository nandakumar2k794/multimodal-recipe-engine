import { useState } from "react";
import type { Frame, Step } from "../api/types";
import { formatTime } from "../lib/format";
import Lightbox from "./Lightbox";

interface Props {
  frames: Frame[];
  steps: Step[];
  durationSec: number;
}

const FRAME_SLOT_PX = 80; // minimum horizontal room per frame so thumbnails never overlap
const LANE_PX = 32;

interface PlacedStep {
  step: Step;
  start: number;
  end: number;
  lane: number;
}

/** Greedy lane assignment: a step goes in the first lane that is free at its start time. */
export function placeSteps(steps: Step[]): PlacedStep[] {
  const timed = steps
    .filter((s): s is Step & { start_sec: number; end_sec: number } => s.start_sec != null && s.end_sec != null)
    .map((step) => ({ step, start: step.start_sec, end: Math.max(step.end_sec, step.start_sec) }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
  const laneEnds: number[] = [];
  return timed.map((t) => {
    let lane = laneEnds.findIndex((end) => end <= t.start + 0.01);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(t.end);
    } else {
      laneEnds[lane] = t.end;
    }
    return { ...t, lane };
  });
}

export function tickInterval(durationSec: number): number {
  if (durationSec <= 150) return 15;
  if (durationSec <= 400) return 30;
  return 60;
}

/**
 * The product's core idea made visible: video frames and recipe steps on one shared clock.
 * Each step bar sits under the frames that were on screen while it was being said. Steps link to their cards.
 */
export default function TimelineStrip({ frames, steps, durationSec }: Props) {
  const [open, setOpen] = useState<Frame | null>(null);
  const duration = Math.max(durationSec, 1);
  const pct = (t: number) => `${Math.min(100, Math.max(0, (t / duration) * 100))}%`;
  const shownFrames = frames.filter((f) => Boolean(f.url));
  const placed = placeSteps(steps);
  const lanes = Math.max(1, ...placed.map((p) => p.lane + 1));
  const step = tickInterval(duration);
  const ticks: number[] = [];
  for (let t = 0; t <= duration; t += step) ticks.push(t);
  const minWidth = Math.max(720, shownFrames.length * FRAME_SLOT_PX + 96);

  return (
    <section aria-label="Alignment timeline" className="hard overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 bg-navy px-4 py-3">
        <h3 className="text-xl font-bold text-white">Alignment timeline</h3>
        <p className="text-sm text-[#c9def2]">
          Video frames on top, recipe steps below, on one clock. Select a step to jump to it.
          {minWidth > 900 && " Scroll sideways for the whole video →"}
        </p>
      </div>

      <div className="overflow-x-auto">
        <div style={{ minWidth }} className="px-12 pb-4 pt-5">
          <p className="label mb-2 text-muted">Shown</p>
          <div className="relative h-[4.5rem]">
            {shownFrames.map((f) => (
              <button
                key={f.index}
                type="button"
                onClick={() => setOpen(f)}
                aria-label={`Enlarge frame at ${formatTime(f.timestamp)}`}
                className="group absolute top-0 -translate-x-1/2 text-center"
                style={{ left: pct(f.timestamp) }}
              >
                <img
                  src={f.url}
                  alt={f.observation?.description || `Video frame at ${formatTime(f.timestamp)}`}
                  loading="lazy"
                  className="h-11 w-[4.5rem] border-2 border-navy object-cover group-hover:border-brand"
                />
                <span className="label mt-1 block text-muted">{formatTime(f.timestamp)}</span>
              </button>
            ))}
          </div>

          <p className="label mb-2 mt-3 text-muted">Said</p>
          <div className="relative border-y-2 border-navy bg-brand-tint" style={{ height: lanes * LANE_PX + 8 }}>
            {placed.map(({ step: s, start, end, lane }) => (
              <a
                key={s.order}
                href={`#step-${s.order}`}
                title={s.instruction}
                className={`label absolute flex items-center justify-center overflow-hidden border-2 border-navy text-center ${
                  s.uncertain ? "hatch" : "bg-brand text-white hover:bg-brand-dark"
                }`}
                style={{
                  left: pct(start),
                  width: `max(${pct(end - start)}, 1.4rem)`,
                  top: 4 + lane * LANE_PX,
                  height: LANE_PX - 6,
                }}
              >
                {s.order}
              </a>
            ))}
          </div>

          <div className="relative mt-1 h-6" aria-hidden="true">
            {ticks.map((t) => (
              <span key={t} className="label absolute -translate-x-1/2 text-muted" style={{ left: pct(t) }}>
                {formatTime(t)}
              </span>
            ))}
          </div>
        </div>
      </div>

      {open?.url && (
        <Lightbox
          src={open.url}
          alt={open.observation?.description || `Video frame at ${formatTime(open.timestamp)}`}
          caption={`${formatTime(open.timestamp)}${open.observation?.description ? ` · ${open.observation.description}` : ""}`}
          onClose={() => setOpen(null)}
        />
      )}
    </section>
  );
}
