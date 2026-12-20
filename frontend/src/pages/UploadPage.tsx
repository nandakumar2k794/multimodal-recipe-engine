import { useEffect, useState, type DragEvent, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, uploadFile } from "../api/client";
import type { LanguageOption } from "../api/types";
import { AlertIcon, EarIcon, EyeIcon, ShieldIcon, SnowflakeIcon, UploadIcon } from "../components/icons";
import { formatBytes } from "../lib/format";
import { validateFile } from "../lib/validateFile";

type Phase = "idle" | "preparing" | "uploading" | "starting";

const FEATURES = [
  { icon: EarIcon, title: "Listens in your language", text: "Hindi, Tamil, Telugu, Malayalam and English. The original words are always kept." },
  { icon: EyeIcon, title: "Watches every step", text: "Frames from the video confirm what is being added, stirred or cooked." },
  { icon: ShieldIcon, title: "Never invents quantities", text: "Anything not said or shown is flagged for you to check, not guessed." },
];

export default function UploadPage() {
  const navigate = useNavigate();
  const [languages, setLanguages] = useState<LanguageOption[]>([]);
  const [source, setSource] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    api
      .listLanguages()
      .then((r) => {
        setLanguages(r.sourceLanguages);
        setSource(r.sourceLanguages[0]?.code ?? "");
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not load languages."));
  }, []);

  const busy = phase !== "idle";

  function choose(f: File | null) {
    setFile(f);
    setError(f ? validateFile(f) : null);
  }

  function onDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    if (!busy) choose(e.dataTransfer.files?.[0] ?? null);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!file || !source) return;
    const problem = validateFile(file);
    if (problem) return setError(problem);
    setError(null);
    try {
      setPhase("preparing");
      const created = await api.createVideo({
        filename: file.name,
        contentType: file.type,
        sizeBytes: file.size,
        sourceLanguage: source,
        outputLanguage: "en",
      });
      setPhase("uploading");
      await uploadFile(created.uploadUrl, file, created.uploadHeaders, setProgress);
      setPhase("starting");
      await api.startVideo(created.videoId);
      navigate(`/videos/${created.videoId}`);
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Something went wrong.");
      setPhase("idle");
      setProgress(0);
    }
  }

  const canSubmit = !busy && file !== null && source !== "" && validateFile(file) === null;

  return (
    <main className="mx-auto max-w-5xl px-4 pb-10 pt-10 sm:pt-16">
      <section className="text-center">
        <p className="mx-auto inline-flex items-center gap-2 rounded-full border border-amber-300/30 bg-amber-400/10 px-4 py-1.5 text-sm text-amber-200">
          <SnowflakeIcon /> Cooking video in, trustworthy recipe out
        </p>
        <h1 className="mx-auto mt-6 max-w-3xl font-display text-4xl leading-tight text-slate-50 sm:text-6xl">
          Turn any cooking video into a recipe you can <span className="text-gradient-ember">trust</span>
        </h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-300">
          Upload a cooking video up to about 10 minutes. We combine what is said with what is shown, then flag anything we
          are not sure about.
        </p>
      </section>

      <form onSubmit={onSubmit} className="glass-strong mx-auto mt-10 max-w-2xl space-y-6 rounded-3xl p-6 sm:p-8">
        <fieldset disabled={busy}>
          <legend className="mb-3 text-sm font-medium text-slate-300">Language spoken in the video</legend>
          <div role="radiogroup" aria-label="Spoken language" className="flex flex-wrap gap-2">
            {languages.map((l) => {
              const selected = l.code === source;
              return (
                <button
                  key={l.code}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => setSource(l.code)}
                  className={`rounded-full px-4 py-2 text-sm transition focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                    selected
                      ? "bg-gradient-to-br from-amber-300 to-amber-500 font-semibold text-night-950 ember-glow"
                      : "bg-white/5 text-slate-200 ring-1 ring-white/15 hover:bg-white/10"
                  }`}
                >
                  {l.name}
                </button>
              );
            })}
          </div>
        </fieldset>

        <label
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition focus-within:ring-2 focus-within:ring-amber-300 ${
            dragging ? "border-amber-300 bg-amber-400/10" : "border-sky-200/30 bg-white/5 hover:border-amber-300/60"
          } ${busy ? "pointer-events-none opacity-60" : ""}`}
        >
          <input
            type="file"
            accept="video/mp4,video/quicktime,video/webm"
            disabled={busy}
            onChange={(e) => choose(e.target.files?.[0] ?? null)}
            className="sr-only"
          />
          <UploadIcon className="text-4xl text-amber-300" />
          {file ? (
            <>
              <span className="mt-3 max-w-full break-all font-medium text-slate-50">{file.name}</span>
              <span className="mt-1 text-sm text-slate-400">{formatBytes(file.size)} · click to choose a different file</span>
            </>
          ) : (
            <>
              <span className="mt-3 font-medium text-slate-50">Drop your video here or click to browse</span>
              <span className="mt-1 text-sm text-slate-400">MP4, MOV or WebM · up to 500 MB · about 10 minutes</span>
            </>
          )}
        </label>

        {phase === "uploading" && (
          <div aria-label="Upload progress">
            <div className="h-2 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-300 to-amber-500 transition-all"
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            </div>
            <p className="mt-2 text-sm text-slate-300">Uploading… {Math.round(progress * 100)}%</p>
          </div>
        )}
        {phase === "preparing" && <p className="text-sm text-slate-300">Preparing upload…</p>}
        {phase === "starting" && <p className="text-sm text-slate-300">Starting processing…</p>}

        {error && (
          <p role="alert" className="flex items-start gap-2 rounded-xl border border-red-300/30 bg-red-500/10 px-4 py-3 text-sm text-red-100">
            <AlertIcon className="mt-0.5 shrink-0 text-red-300" /> {error}
          </p>
        )}

        <button
          type="submit"
          disabled={!canSubmit}
          className="ember-glow w-full rounded-xl bg-gradient-to-br from-amber-300 to-amber-500 px-6 py-3.5 text-base font-semibold text-night-950 transition hover:brightness-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-white disabled:cursor-not-allowed disabled:bg-white/10 disabled:bg-none disabled:text-slate-400 disabled:shadow-none disabled:brightness-100"
        >
          Create recipe
        </button>
      </form>

      <section className="mt-14 grid gap-4 sm:grid-cols-3" aria-label="How it works">
        {FEATURES.map(({ icon: FeatureIcon, title, text }) => (
          <div key={title} className="glass rounded-2xl p-5">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-300/10 text-2xl text-amber-300">
              <FeatureIcon />
            </span>
            <h2 className="mt-4 font-display text-lg text-slate-50">{title}</h2>
            <p className="mt-1 text-sm text-slate-400">{text}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
