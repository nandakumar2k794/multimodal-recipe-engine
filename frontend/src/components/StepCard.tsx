import { useState } from "react";
import type { Alignment, Frame, Step } from "../api/types";
import { ALIGNMENT_LABELS, formatRange, formatTime } from "../lib/format";
import Badge from "./Badge";
import { AlertIcon, EyeIcon } from "./icons";
import Lightbox from "./Lightbox";

interface Props {
  step: Step;
  frames: Frame[];
  sourceLanguageName: string;
}

const MAX_THUMBS = 4;

/** The numeral gutter is coloured by how well speech and video agree. */
const GUTTER: Record<Alignment, string> = {
  confirmed: "bg-ok text-white",
  speech_only: "bg-navy-2 text-white",
  visual_only: "bg-brand text-white",
  conflict: "hatch",
};

export default function StepCard({ step, frames, sourceLanguageName }: Props) {
  const [open, setOpen] = useState<Frame | null>(null);
  const align = ALIGNMENT_LABELS[step.alignment];
  const refs = step.frame_refs
    .map((i) => frames.find((f) => f.index === i))
    .filter((f): f is Frame => f !== undefined && Boolean(f.url))
    .slice(0, MAX_THUMBS);
  const range = formatRange(step.start_sec, step.end_sec);

  return (
    <li id={`step-${step.order}`} className="scroll-mt-6" data-testid="step">
      <div className="hard-sm grid grid-cols-[4.25rem_minmax(0,1fr)] sm:grid-cols-[5.5rem_minmax(0,1fr)]">
        <div className={`flex flex-col items-center gap-1 py-4 ${GUTTER[step.alignment]}`} aria-hidden="true">
          <span className="font-mono text-3xl font-bold leading-none sm:text-4xl">{String(step.order).padStart(2, "0")}</span>
          {range && <span className="label text-center opacity-90">{range}</span>}
        </div>

        <div className="min-w-0 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={align.tone}>{align.label}</Badge>
            {step.uncertain && (
              <Badge tone="warn">
                <AlertIcon /> Needs review
              </Badge>
            )}
            {range && <span className="sr-only">{range}</span>}
          </div>

          <p className="mt-3 text-xl font-semibold leading-snug text-navy sm:text-[1.375rem]">
            <span className="sr-only">Step {step.order}: </span>
            {step.instruction}
          </p>

          {step.original_text && (
            <blockquote className="relative mt-6 border-2 border-navy/25 bg-brand-tint px-4 pb-3 pt-5">
              <span className="label absolute -top-3 left-3 bg-navy px-2 py-1 text-white">Said in {sourceLanguageName}</span>
              <span className="block text-lg text-navy" lang={step.original_language ?? undefined}>
                {step.original_text}
              </span>
            </blockquote>
          )}

          {step.visual_cue && (
            <p className="mt-4 flex items-start gap-2 text-base text-ink">
              <EyeIcon className="mt-1 shrink-0 text-lg text-brand" /> <span>Seen: {step.visual_cue}</span>
            </p>
          )}

          {step.uncertainty_note && (
            <p className="hatch mt-4 flex items-start gap-2 px-3 py-2 text-sm" role="note">
              <AlertIcon className="mt-0.5 shrink-0 text-base" /> <span>{step.uncertainty_note}</span>
            </p>
          )}

          {refs.length > 0 && (
            <div className="film mt-5 flex flex-wrap gap-3">
              {refs.map((f) => (
                <button
                  key={f.index}
                  type="button"
                  onClick={() => setOpen(f)}
                  className="group block text-left"
                  aria-label={`Enlarge frame at ${formatTime(f.timestamp)}`}
                >
                  <img
                    src={f.url}
                    alt={f.observation?.description || `Video frame at ${formatTime(f.timestamp)}`}
                    loading="lazy"
                    className="h-20 w-32 border border-white/30 object-cover transition group-hover:border-brand-light"
                  />
                  <span className="label mt-1 block text-center text-ice">{formatTime(f.timestamp)}</span>
                </button>
              ))}
            </div>
          )}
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
    </li>
  );
}
