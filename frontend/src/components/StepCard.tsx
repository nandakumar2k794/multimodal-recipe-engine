import { useState } from "react";
import type { Frame, Step } from "../api/types";
import { ALIGNMENT_LABELS, formatRange, formatTime } from "../lib/format";
import Badge from "./Badge";
import { AlertIcon, ClockIcon, EyeIcon } from "./icons";
import Lightbox from "./Lightbox";

interface Props {
  step: Step;
  frames: Frame[];
  sourceLanguageName: string;
}

const MAX_THUMBS = 4;

export default function StepCard({ step, frames, sourceLanguageName }: Props) {
  const [open, setOpen] = useState<Frame | null>(null);
  const align = ALIGNMENT_LABELS[step.alignment];
  const refs = step.frame_refs
    .map((i) => frames.find((f) => f.index === i))
    .filter((f): f is Frame => f !== undefined && Boolean(f.url))
    .slice(0, MAX_THUMBS);
  const range = formatRange(step.start_sec, step.end_sec);

  return (
    <li className="relative pl-14" data-testid="step">
      <span
        className={`absolute left-0 top-1 flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 to-amber-600 text-base font-semibold text-night-950 ember-glow ${
          step.uncertain ? "ring-2 ring-amber-200/60 ring-offset-2 ring-offset-night-800" : ""
        }`}
        aria-hidden="true"
      >
        {step.order}
      </span>

      <div className={`glass rounded-2xl p-5 ${step.uncertain ? "border-amber-300/40" : ""}`}>
        <div className="flex flex-wrap items-center gap-2">
          {range && (
            <span className="inline-flex items-center gap-1 text-sm text-slate-400">
              <ClockIcon /> {range}
            </span>
          )}
          <Badge tone={align.tone}>{align.label}</Badge>
          {step.uncertain && (
            <Badge tone="warn">
              <AlertIcon /> Needs review
            </Badge>
          )}
        </div>

        <p className="mt-3 font-display text-xl leading-snug text-slate-50">
          <span className="sr-only">Step {step.order}: </span>
          {step.instruction}
        </p>

        {step.original_text && (
          <blockquote className="mt-4 rounded-xl border-l-2 border-amber-300/70 bg-night-950/40 px-4 py-3">
            <span className="block text-[11px] font-semibold uppercase tracking-widest text-amber-300/80">
              Said in {sourceLanguageName}
            </span>
            <span className="mt-1 block text-base leading-relaxed text-slate-100" lang={step.original_language ?? undefined}>
              {step.original_text}
            </span>
          </blockquote>
        )}

        {step.visual_cue && (
          <p className="mt-3 inline-flex items-start gap-2 text-sm text-sky-200">
            <EyeIcon className="mt-0.5 shrink-0" /> <span>Seen: {step.visual_cue}</span>
          </p>
        )}

        {step.uncertainty_note && (
          <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-400/10 px-3 py-2 text-sm text-amber-100" role="note">
            <AlertIcon className="mt-0.5 shrink-0 text-amber-300" /> <span>{step.uncertainty_note}</span>
          </p>
        )}

        {refs.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-3">
            {refs.map((f) => (
              <button
                key={f.index}
                type="button"
                onClick={() => setOpen(f)}
                className="group block rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                aria-label={`Enlarge frame at ${formatTime(f.timestamp)}`}
              >
                <img
                  src={f.url}
                  alt={f.observation?.description || `Video frame at ${formatTime(f.timestamp)}`}
                  loading="lazy"
                  className="h-20 w-36 rounded-lg border border-white/15 object-cover transition group-hover:scale-105 group-hover:border-amber-300/60"
                />
                <span className="mt-1 block text-center text-xs text-slate-400">{formatTime(f.timestamp)}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {open?.url && (
        <Lightbox
          src={open.url}
          alt={open.observation?.description || `Video frame at ${formatTime(open.timestamp)}`}
          caption={`${formatTime(open.timestamp)}${open.observation?.description ? ` · ${open.observation.description}` : ""}`}
          onClose={() => setOpen(null)}
        />
      )}
    </li>
  );
}
