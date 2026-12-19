import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/client";
import type { LanguageOption, RecipeResponse, VideoStatus } from "../api/types";
import ProgressTimeline from "../components/ProgressTimeline";
import RecipeView from "../components/RecipeView";

const POLL_MS = 4000;

export default function VideoPage() {
  const { videoId = "" } = useParams();
  const [video, setVideo] = useState<VideoStatus | null>(null);
  const [data, setData] = useState<RecipeResponse | null>(null);
  const [languages, setLanguages] = useState<LanguageOption[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.listLanguages().then((r) => setLanguages(r.sourceLanguages)).catch(() => undefined);
  }, []);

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
          const recipe = await api.getRecipe(videoId);
          if (!cancelled) setData(recipe);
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

  const sourceCode = video?.sourceLanguage ?? data?.sourceLanguage ?? "";
  const sourceName = languages.find((l) => l.code === sourceCode)?.name ?? sourceCode.toUpperCase();

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <Link to="/" className="text-sm text-amber-700 underline">
        ← New video
      </Link>
      <h1 className="mt-3 text-xl font-semibold text-stone-700">{video?.filename ?? "Loading…"}</h1>

      {error && (
        <p role="alert" className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          {error}
        </p>
      )}

      {video?.status === "FAILED" && (
        <div role="alert" className="mt-4 rounded border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-800">
          <p className="font-medium">We could not finish this video.</p>
          <p className="mt-1">
            {video.error?.message ?? "No details were recorded."}
            {video.error?.stage ? ` (during ${video.error.stage.toLowerCase().replace(/_/g, " ")})` : ""}
          </p>
          <Link to="/" className="mt-2 inline-block underline">
            Try another video
          </Link>
        </div>
      )}

      {video && video.status !== "FAILED" && !data && <ProgressTimeline status={video.status} />}

      {data && <RecipeView data={data} sourceLanguageName={sourceName} />}
    </main>
  );
}
