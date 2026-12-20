import type { Status } from "../api/types";
import { CheckIcon } from "./icons";

const STAGES: { status: Status; label: string; hint: string }[] = [
  { status: "QUEUED", label: "Queued", hint: "Waiting for a free worker" },
  { status: "PREPROCESSING", label: "Extracting audio and frames", hint: "Picking representative moments from the video" },
  { status: "TRANSCRIBING", label: "Transcribing speech", hint: "Listening in the language you chose" },
  { status: "ANALYZING_FRAMES", label: "Analyzing video frames", hint: "Spotting ingredients, utensils and actions" },
  { status: "GENERATING_RECIPE", label: "Writing the recipe", hint: "Matching what is said with what is shown" },
  { status: "COMPLETED", label: "Done", hint: "Your recipe is ready" },
];

export const STAGE_LABELS: Record<Status, string> = {
  UPLOADING: "Uploading",
  QUEUED: "Queued",
  PREPROCESSING: "Extracting audio and frames",
  TRANSCRIBING: "Transcribing speech",
  ANALYZING_FRAMES: "Analyzing video frames",
  GENERATING_RECIPE: "Writing the recipe",
  COMPLETED: "Done",
  FAILED: "Failed",
};

export default function ProgressTimeline({ status }: { status: Status }) {
  const active = STAGES.findIndex((s) => s.status === status);
  return (
    <ol className="panel mt-8 p-6" aria-label="Processing progress">
      {STAGES.map((s, i) => {
        const done = i < active || status === "COMPLETED";
        const current = i === active && status !== "COMPLETED";
        return (
          <li
            key={s.status}
            aria-current={i === active ? "step" : undefined}
            className="relative flex items-start gap-4 py-3"
          >
            {i < STAGES.length - 1 && (
              <span
                aria-hidden="true"
                className={`absolute left-4 top-12 h-[calc(100%-1.5rem)] w-px ${done ? "bg-brand" : "bg-line"}`}
              />
            )}
            <span
              className={`relative flex h-8 w-8 shrink-0 items-center justify-center text-sm font-semibold ${
                done
                  ? "bg-brand text-white"
                  : current
                    ? "pulse-ring border-2 border-brand bg-brand-tint text-brand-dark"
                    : "border border-line bg-white text-muted"
              }`}
            >
              {done ? <CheckIcon /> : i + 1}
            </span>
            <div className="pt-0.5">
              <p className={done ? "text-ink" : current ? "font-semibold text-navy" : "text-muted"}>{s.label}</p>
              {current && <p className="text-sm text-muted">{s.hint}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
