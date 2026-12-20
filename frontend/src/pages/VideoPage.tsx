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

  const crumb = (
    <div className="mx-auto flex max-w-6xl flex-wrap items-baseline gap-x-4 gap-y-1 px-4 pt-5">
      <Link to="/" className="label border-b-2 border-brand pb-0.5 text-brand-dark hover:bg-brand-tint">
        ← New video
      </Link>
      <span className="break-all text-sm text-ink/80">{video?.filename ?? "Loading…"}</span>
    </div>
  );

  if (data) {
    return (
      <main>
        {crumb}
        <div className="mt-4">
          <RecipeView data={data} sourceLanguageName={sourceName} durationSec={video?.durationSec} />
        </div>
      </main>
    );
  }

  return (
    <main>
      {crumb}

      {error && (
        <div className="mx-auto mt-4 max-w-6xl px-4">
          <p role="alert" className="flex items-start gap-2 border-2 border-danger-dark bg-danger-tint px-4 py-3 text-base text-danger-dark">
            <AlertIcon className="mt-1 shrink-0" /> {error}
          </p>
        </div>
      )}

      {video?.status === "FAILED" && (
        <div className="mx-auto mt-6 max-w-6xl px-4">
          <div role="alert" className="hard border-danger-dark p-6">
            <p className="flex items-center gap-2 text-xl font-bold text-danger-dark">
              <AlertIcon /> We could not finish this video
            </p>
            <p className="mt-2 text-base text-ink">
              {video.error?.message ?? "No details were recorded."}
              {video.error?.stage ? ` (during ${video.error.stage.toLowerCase().replace(/_/g, " ")})` : ""}
            </p>
            <Link to="/" className="btn-hard mt-5 inline-block px-6 py-2.5 text-base">
              Try another video
            </Link>
          </div>
        </div>
      )}

      {processing && (
        <>
          <section className="hero-band mt-5">
            <div className="mx-auto max-w-6xl px-4 pb-24 pt-10">
              <p className="label text-brand-light">Processing</p>
              <h1 className="mt-3 text-4xl font-bold leading-tight text-white sm:text-5xl">Cooking up your recipe</h1>
              <p className="mt-3 max-w-2xl text-lg text-[#c9def2]">
                This usually takes one to three minutes. You can leave this page open.
              </p>
            </div>
          </section>
          <section className="relative z-10 mx-auto -mt-14 max-w-6xl px-4 pb-10">
            <ProgressTimeline status={video.status} />
          </section>
        </>
      )}
    </main>
  );
}
