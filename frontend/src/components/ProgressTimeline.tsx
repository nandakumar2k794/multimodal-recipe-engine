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
    <ol className="glass-strong mt-8 space-y-1 rounded-3xl p-6" aria-label="Processing progress">
      {STAGES.map((s, i) => {
        const done = i < active || status === "COMPLETED";
        const current = i === active && status !== "COMPLETED";
        return (
          <li
            key={s.status}
            aria-current={i === active ? "step" : undefined}
            className="relative flex items-start gap-4 py-2.5"
          >
            {i < STAGES.length - 1 && (
              <span
                aria-hidden="true"
                className={`absolute left-4 top-11 h-[calc(100%-1.25rem)] w-px ${done ? "bg-amber-300/60" : "bg-white/10"}`}
              />
            )}
            <span
              className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm ${
                done
                  ? "bg-gradient-to-br from-amber-300 to-amber-600 text-night-950"
                  : current
                    ? "pulse-ring bg-amber-400/20 text-amber-200 ring-2 ring-amber-300"
                    : "bg-white/5 text-slate-500 ring-1 ring-white/10"
              }`}
            >
              {done ? <CheckIcon /> : <span className="text-xs">{i + 1}</span>}
            </span>
            <div>
              <p className={done ? "text-slate-300" : current ? "font-medium text-slate-50" : "text-slate-500"}>
                {s.label}
              </p>
              {current && <p className="text-sm text-slate-400">{s.hint}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
