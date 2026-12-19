import type { Frame, Step } from "../api/types";
import { ALIGNMENT_LABELS, formatRange, formatTime } from "../lib/format";
import Badge from "./Badge";

interface Props {
  step: Step;
  frames: Frame[];
  sourceLanguageName: string;
}

const MAX_THUMBS = 4;

export default function StepCard({ step, frames, sourceLanguageName }: Props) {
  const align = ALIGNMENT_LABELS[step.alignment];
  const refs = step.frame_refs
    .map((i) => frames.find((f) => f.index === i))
    .filter((f): f is Frame => f !== undefined && Boolean(f.url))
    .slice(0, MAX_THUMBS);
  const range = formatRange(step.start_sec, step.end_sec);

  return (
    <li
      className={`rounded border bg-white p-4 ${step.uncertain ? "border-amber-300" : "border-stone-200"}`}
      data-testid="step"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-600 text-sm font-semibold text-white">
          {step.order}
        </span>
        {range && <span className="text-sm text-stone-500">{range}</span>}
        <Badge tone={align.tone}>{align.label}</Badge>
        {step.uncertain && <Badge tone="warn">Needs review</Badge>}
      </div>

      <p className="mt-2 text-lg">{step.instruction}</p>

      {step.original_text && (
        <p className="mt-2 rounded bg-stone-100 px-3 py-2 text-sm">
          <span className="mr-2 text-xs font-medium uppercase text-stone-500">Said in {sourceLanguageName}</span>
          <span lang={step.original_language ?? undefined}>{step.original_text}</span>
        </p>
      )}

      {step.visual_cue && <p className="mt-2 text-sm text-stone-700">Seen: {step.visual_cue}</p>}

      {step.uncertainty_note && (
        <p className="mt-2 text-sm text-amber-900" role="note">
          {step.uncertainty_note}
        </p>
      )}

      {refs.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {refs.map((f) => (
            <a key={f.index} href={f.url} target="_blank" rel="noreferrer" className="block">
              <img
                src={f.url}
                alt={f.observation?.description || `Video frame at ${formatTime(f.timestamp)}`}
                loading="lazy"
                className="h-16 w-28 rounded border border-stone-200 object-cover"
              />
              <span className="block text-center text-xs text-stone-500">{formatTime(f.timestamp)}</span>
            </a>
          ))}
        </div>
      )}
    </li>
  );
}
