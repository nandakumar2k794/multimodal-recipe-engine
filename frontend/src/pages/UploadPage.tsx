import { useEffect, useState, type DragEvent, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, uploadFile } from "../api/client";
import type { LanguageOption } from "../api/types";
import { AlertIcon, CheckIcon, ClockIcon, EarIcon, EyeIcon, ShieldIcon, UploadIcon } from "../components/icons";
import { formatBytes } from "../lib/format";
import { validateFile } from "../lib/validateFile";

type Phase = "idle" | "preparing" | "uploading" | "starting";

const FACTS = [
  { icon: ClockIcon, label: "Length", value: "Up to about 10 minutes" },
  { icon: EarIcon, label: "Languages", value: "Hindi, Tamil, Telugu, Malayalam, English" },
  { icon: EyeIcon, label: "Format", value: "MP4, MOV or WebM, up to 500 MB" },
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
    <main className="mx-auto grid max-w-6xl gap-10 px-4 pb-12 pt-10 lg:grid-cols-[minmax(0,1fr)_26rem] lg:items-start lg:pt-16">
      <section>
        <p className="chip label">Cooking video in · Trustworthy recipe out</p>
        <h1 className="mt-6 text-balance text-4xl font-bold leading-[1.08] sm:text-5xl lg:text-6xl">
          Turn any cooking video into a recipe you can <span className="text-brand">trust</span>
        </h1>
        <p className="label mt-8 flex items-center gap-4 text-muted">
          Speech plus vision, in your language
          <span className="h-px flex-1 bg-[#8fb7da]" aria-hidden="true" />
        </p>
        <p className="mt-6 max-w-2xl text-lg text-ink">
          Upload a cooking video and get a structured recipe. We combine <strong>what is said</strong> with{" "}
          <strong>what is shown</strong>, keep the original words, and flag anything we are not sure about instead of
          guessing quantities.
        </p>

        <dl className="panel-soft mt-10 grid sm:grid-cols-3">
          {FACTS.map(({ icon: FactIcon, label, value }) => (
            <div key={label} className="border-t border-line px-4 py-4 first:border-t-0 sm:border-l sm:border-t-0 sm:first:border-l-0">
              <dt className="label flex items-center gap-2 text-muted">
                <FactIcon className="text-base text-brand" /> {label}
              </dt>
              <dd className="mt-1 text-base font-semibold text-navy">{value}</dd>
            </div>
          ))}
        </dl>

        <ul className="mt-8 grid gap-3 text-base sm:grid-cols-2" aria-label="What makes it trustworthy">
          <li className="flex items-start gap-3">
            <ShieldIcon className="mt-1 shrink-0 text-xl text-brand" />
            <span>Quantities that were never said are labelled as estimates, or left blank.</span>
          </li>
          <li className="flex items-start gap-3">
            <EyeIcon className="mt-1 shrink-0 text-xl text-brand" />
            <span>Each step shows the video frames it is based on.</span>
          </li>
        </ul>
      </section>

      <form onSubmit={onSubmit} className="panel lg:sticky lg:top-6">
        <p className="label flex items-center gap-2 bg-ok px-5 py-2.5 text-white">
          <CheckIcon className="text-base" /> Ready to upload
        </p>
        <div className="space-y-6 p-5">
          <fieldset disabled={busy}>
            <legend className="label mb-3 text-muted">Language spoken in the video</legend>
            <div role="radiogroup" aria-label="Spoken language" className="flex flex-wrap gap-2">
              {languages.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  role="radio"
                  aria-checked={l.code === source}
                  onClick={() => setSource(l.code)}
                  className="choice px-4 py-2 text-base"
                >
                  {l.name}
                </button>
              ))}
            </div>
          </fieldset>

          <label
            onDragOver={(e) => {
              e.preventDefault();
              if (!busy) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={onDrop}
            className={`flex cursor-pointer flex-col items-center justify-center border-2 border-dashed px-4 py-9 text-center transition focus-within:outline focus-within:outline-2 focus-within:outline-brand ${
              dragging ? "border-brand bg-brand-tint" : "border-[#8fb7da] bg-[#f4f9fd] hover:border-brand"
            } ${busy ? "pointer-events-none opacity-60" : ""}`}
          >
            <input
              type="file"
              accept="video/mp4,video/quicktime,video/webm"
              disabled={busy}
              onChange={(e) => choose(e.target.files?.[0] ?? null)}
              className="sr-only"
            />
            <UploadIcon className="text-4xl text-brand" />
            {file ? (
              <>
                <span className="mt-3 max-w-full break-all text-base font-semibold text-navy">{file.name}</span>
                <span className="mt-1 text-sm text-muted">{formatBytes(file.size)} · click to choose a different file</span>
              </>
            ) : (
              <>
                <span className="mt-3 text-base font-semibold text-navy">Drop your video here or click to browse</span>
                <span className="mt-1 text-sm text-muted">MP4, MOV or WebM</span>
              </>
            )}
          </label>

          {phase === "uploading" && (
            <div aria-label="Upload progress">
              <div className="h-2 bg-[#dbe8f4]">
                <div className="h-full bg-brand transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
              </div>
              <p className="mt-2 text-sm text-ink">Uploading… {Math.round(progress * 100)}%</p>
            </div>
          )}
          {phase === "preparing" && <p className="text-sm text-ink">Preparing upload…</p>}
          {phase === "starting" && <p className="text-sm text-ink">Starting processing…</p>}

          {error && (
            <p role="alert" className="flex items-start gap-2 border border-[#e5a3a3] bg-danger-tint px-3 py-2 text-sm text-danger-dark">
              <AlertIcon className="mt-0.5 shrink-0 text-base" /> {error}
            </p>
          )}

          <button type="submit" disabled={!canSubmit} className="btn-primary w-full px-6 py-3 text-base">
            Create recipe
          </button>
        </div>
      </form>
    </main>
  );
}
