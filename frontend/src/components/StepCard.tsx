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
    <li className="relative pl-16" data-testid="step">
      <span
        className="absolute left-0 top-0 flex h-11 w-11 items-center justify-center bg-brand text-lg font-semibold text-white ring-4 ring-sky"
        aria-hidden="true"
      >
        {step.order}
      </span>

      <div className={`panel p-5 ${step.uncertain ? "border-warn-line" : ""}`}>
        <div className="flex flex-wrap items-center gap-2">
          {range && (
            <span className="label inline-flex items-center gap-1.5 text-muted">
              <ClockIcon className="text-base" /> {range}
            </span>
          )}
          <Badge tone={align.tone}>{align.label}</Badge>
          {step.uncertain && (
            <Badge tone="warn">
              <AlertIcon /> Needs review
            </Badge>
          )}
        </div>

        <p className="mt-3 text-xl font-semibold leading-snug text-navy">
          <span className="sr-only">Step {step.order}: </span>
          {step.instruction}
        </p>

        {step.original_text && (
          <blockquote className="mt-4 border-l-4 border-brand bg-brand-tint px-4 py-3">
            <span className="label block text-brand-dark">Said in {sourceLanguageName}</span>
            <span className="mt-1 block text-lg text-navy" lang={step.original_language ?? undefined}>
              {step.original_text}
            </span>
          </blockquote>
        )}

        {step.visual_cue && (
          <p className="mt-3 flex items-start gap-2 text-base text-ink">
            <EyeIcon className="mt-1 shrink-0 text-lg text-brand" /> <span>Seen: {step.visual_cue}</span>
          </p>
        )}

        {step.uncertainty_note && (
          <p className="mt-3 flex items-start gap-2 border border-warn-line bg-warn-tint px-3 py-2 text-sm text-warn-dark" role="note">
            <AlertIcon className="mt-0.5 shrink-0 text-base" /> <span>{step.uncertainty_note}</span>
          </p>
        )}

        {refs.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-3">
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
                  className="h-20 w-36 border border-line object-cover transition group-hover:border-brand"
                />
                <span className="label mt-1 block text-muted">{formatTime(f.timestamp)}</span>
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
