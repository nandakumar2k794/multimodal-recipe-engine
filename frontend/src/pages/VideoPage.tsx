import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api/client";
import type { LanguageOption, RecipeResponse, VideoStatus } from "../api/types";
import { AlertIcon } from "../components/icons";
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
  const processing = video !== null && video.status !== "FAILED" && !data;

  return (
    <main className="mx-auto max-w-3xl px-4 pb-10 pt-8">
      <Link to="/" className="inline-flex items-center gap-1 text-sm text-amber-300 hover:text-amber-200">
        ← New video
      </Link>
      <p className="mt-3 break-all text-sm text-slate-400">{video?.filename ?? "Loading…"}</p>

      {processing && (
        <section className="mt-6 text-center">
          <h1 className="font-display text-3xl text-slate-50 sm:text-4xl">Cooking up your recipe</h1>
          <p className="mt-2 text-slate-300">This usually takes one to three minutes. You can leave this page open.</p>
        </section>
      )}

      {error && (
        <p role="alert" className="mt-4 flex items-start gap-2 rounded-xl border border-red-300/30 bg-red-500/10 px-4 py-3 text-sm text-red-100">
          <AlertIcon className="mt-0.5 shrink-0 text-red-300" /> {error}
        </p>
      )}

      {video?.status === "FAILED" && (
        <div role="alert" className="glass mt-8 rounded-3xl border-red-300/30 p-6 text-red-100">
          <p className="flex items-center gap-2 font-display text-xl text-red-50">
            <AlertIcon className="text-red-300" /> We could not finish this video
          </p>
          <p className="mt-2 text-sm">
            {video.error?.message ?? "No details were recorded."}
            {video.error?.stage ? ` (during ${video.error.stage.toLowerCase().replace(/_/g, " ")})` : ""}
          </p>
          <Link
            to="/"
            className="mt-4 inline-block rounded-lg bg-amber-300 px-4 py-2 text-sm font-semibold text-night-950 hover:brightness-110"
          >
            Try another video
          </Link>
        </div>
      )}

      {processing && <ProgressTimeline status={video.status} />}

      {data && <RecipeView data={data} sourceLanguageName={sourceName} durationSec={video?.durationSec} />}
    </main>
  );
}
