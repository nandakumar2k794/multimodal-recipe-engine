import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/client";
import type { RecipeResponse, Status, VideoStatus } from "../api/types";

const POLL_MS = 4000;
const STAGES: Status[] = ["QUEUED", "PREPROCESSING", "TRANSCRIBING", "ANALYZING_FRAMES", "GENERATING_RECIPE", "COMPLETED"];
const LABELS: Record<Status, string> = {
  UPLOADING: "Uploading",
  QUEUED: "Queued",
  PREPROCESSING: "Extracting audio and frames",
  TRANSCRIBING: "Transcribing speech",
  ANALYZING_FRAMES: "Analyzing video frames",
  GENERATING_RECIPE: "Writing the recipe",
  COMPLETED: "Done",
  FAILED: "Failed",
};

/** Placeholder results view: shows status now; the full recipe UI is a later task. */
export default function VideoPage() {
  const { videoId = "" } = useParams();
  const [video, setVideo] = useState<VideoStatus | null>(null);
  const [recipe, setRecipe] = useState<RecipeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function poll() {
      try {
        const v = await api.getVideo(videoId);
        if (cancelled) return;
        setVideo(v);
        setError(null);
        if (v.status === "COMPLETED") {
          setRecipe(await api.getRecipe(videoId));
          return;
        }
        if (v.status === "FAILED") return;
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : "Could not load status.");
      }
      timer = setTimeout(poll, POLL_MS);
    }
    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [videoId]);

  const activeIndex = video ? STAGES.indexOf(video.status) : -1;

  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <Link to="/" className="text-sm text-amber-700 underline">
        ← New video
      </Link>
      <h1 className="mt-3 text-2xl font-semibold">{video?.filename ?? "Processing"}</h1>

      {error && (
        <p role="alert" className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      {video?.status === "FAILED" && (
        <p role="alert" className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          Processing failed during {video.error?.stage ?? "an unknown stage"}: {video.error?.message ?? "no details"}
        </p>
      )}

      {video && video.status !== "FAILED" && (
        <ol className="mt-6 space-y-2">
          {STAGES.map((s, i) => (
            <li key={s} className={i < activeIndex ? "text-stone-500" : i === activeIndex ? "font-medium" : "text-stone-400"}>
              {i < activeIndex ? "✓" : i === activeIndex ? "→" : "•"} {LABELS[s]}
            </li>
          ))}
        </ol>
      )}

      {recipe && (
        <pre className="mt-6 overflow-auto rounded bg-white p-3 text-xs">{JSON.stringify(recipe.recipe, null, 2)}</pre>
      )}
    </main>
  );
}
