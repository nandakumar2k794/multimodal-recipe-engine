import type { Status } from "../api/types";

const STAGES: Status[] = ["QUEUED", "PREPROCESSING", "TRANSCRIBING", "ANALYZING_FRAMES", "GENERATING_RECIPE", "COMPLETED"];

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
  const active = STAGES.indexOf(status);
  return (
    <ol className="mt-6 space-y-2" aria-label="Processing progress">
      {STAGES.map((s, i) => (
        <li
          key={s}
          aria-current={i === active ? "step" : undefined}
          className={i < active ? "text-stone-500" : i === active ? "font-medium" : "text-stone-400"}
        >
          {i < active || status === "COMPLETED" ? "✓" : i === active ? "→" : "•"} {STAGE_LABELS[s]}
        </li>
      ))}
    </ol>
  );
}
