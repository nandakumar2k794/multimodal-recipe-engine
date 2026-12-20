import type { Status } from "../api/types";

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

/** Six film frames: finished stages are filled, the current one pulses. */
export default function ProgressTimeline({ status }: { status: Status }) {
  const active = STAGES.findIndex((s) => s.status === status);
  const current = status === "COMPLETED" ? null : STAGES[active];
  return (
    <div className="hard">
      <ol className="grid grid-cols-2 gap-px bg-navy sm:grid-cols-3 lg:grid-cols-6" aria-label="Processing progress">
        {STAGES.map((s, i) => {
          const done = i < active || status === "COMPLETED";
          const isCurrent = i === active && status !== "COMPLETED";
          return (
            <li
              key={s.status}
              aria-current={i === active ? "step" : undefined}
              className={`bg-white p-4 ${isCurrent ? "pulse-ring relative z-10 outline outline-4 -outline-offset-4 outline-brand" : ""}`}
            >
              <span
                aria-hidden="true"
                className={`block h-2 w-full ${done ? "bg-brand" : isCurrent ? "bg-brand-light" : "bg-line"}`}
              />
              <span className={`label mt-3 block ${done || isCurrent ? "text-brand-dark" : "text-muted"}`}>
                {done ? "Done" : isCurrent ? "In progress" : "Waiting"} · {String(i + 1).padStart(2, "0")}
              </span>
              <span className={`mt-1 block text-base font-semibold ${done || isCurrent ? "text-navy" : "text-muted"}`}>{s.label}</span>
            </li>
          );
        })}
      </ol>
      {current && (
        <p className="border-t-2 border-navy bg-brand-tint px-4 py-3 text-base text-navy">
          <span className="label mr-3 text-brand-dark">Now</span>
          {current.hint}
        </p>
      )}
    </div>
  );
}
