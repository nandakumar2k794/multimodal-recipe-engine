import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, uploadFile } from "../api/client";
import type { LanguageOption } from "../api/types";
import { validateFile } from "../lib/validateFile";

type Phase = "idle" | "preparing" | "uploading" | "starting";

export default function UploadPage() {
  const navigate = useNavigate();
  const [languages, setLanguages] = useState<LanguageOption[]>([]);
  const [source, setSource] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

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

  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <h1 className="text-2xl font-semibold">Multimodal Recipe Engine</h1>
      <p className="mt-2 text-stone-600">
        Upload a short cooking video (about 2–3 minutes). We combine what is said with what is shown to build a recipe,
        and flag anything we are unsure about.
      </p>

      <form onSubmit={onSubmit} className="mt-8 space-y-5">
        <label className="block">
          <span className="text-sm font-medium">Language spoken in the video</span>
          <select
            value={source}
            onChange={(e) => setSource(e.target.value)}
            disabled={busy || languages.length === 0}
            className="mt-1 block w-full rounded border border-stone-300 bg-white px-3 py-2"
          >
            {languages.map((l) => (
              <option key={l.code} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-sm font-medium">Video file</span>
          <input
            type="file"
            accept="video/mp4,video/quicktime,video/webm"
            disabled={busy}
            onChange={(e) => {
              setFile(e.target.files?.[0] ?? null);
              setError(null);
            }}
            className="mt-1 block w-full text-sm"
          />
        </label>

        {phase === "uploading" && (
          <div aria-label="Upload progress">
            <div className="h-2 overflow-hidden rounded bg-stone-200">
              <div className="h-full bg-amber-600 transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            <p className="mt-1 text-sm text-stone-600">Uploading… {Math.round(progress * 100)}%</p>
          </div>
        )}
        {phase === "preparing" && <p className="text-sm text-stone-600">Preparing upload…</p>}
        {phase === "starting" && <p className="text-sm text-stone-600">Starting processing…</p>}

        {error && (
          <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={busy || !file || !source}
          className="rounded bg-amber-600 px-4 py-2 font-medium text-white disabled:opacity-50"
        >
          Create recipe
        </button>
      </form>
    </main>
  );
}
