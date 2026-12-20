import { useEffect, useState, type DragEvent, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, uploadFile } from "../api/client";
import type { LanguageOption } from "../api/types";
import AlignmentDiagram from "../components/AlignmentDiagram";
import { AlertIcon, UploadIcon } from "../components/icons";
import { formatBytes } from "../lib/format";
import { validateFile } from "../lib/validateFile";

type Phase = "idle" | "preparing" | "uploading" | "starting";

const HOW_IT_WORKS = [
  { n: "01", title: "Upload", text: "Drop in a cooking video and pick the language spoken in it." },
  { n: "02", title: "We listen and look", text: "Speech is transcribed. Frames are checked for ingredients and actions." },
  { n: "03", title: "Review the recipe", text: "Steps are timed against the video. Anything unsure is flagged for you." },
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
  const status =
    phase === "preparing" ? "Preparing upload…" : phase === "starting" ? "Starting processing…" : null;

  return (
    <main>
      <section className="hero-band">
        <div className="mx-auto max-w-6xl px-4 pb-28 pt-12 lg:pt-16">
          <p className="label text-brand-light">Multilingual cooking video → structured recipe</p>
          <h1 className="mt-4 max-w-4xl text-balance text-4xl font-bold leading-[1.05] text-white sm:text-5xl lg:text-6xl">
            Every word. Every step.{" "}
            <span className="text-brand-light">One recipe you can trust.</span>
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-[#c9def2]">
            We listen to what the cook says and look at what they do, line the two up on one clock, and flag anything
            we are not sure about instead of guessing quantities.
          </p>
          <AlignmentDiagram className="mt-10" />
        </div>
      </section>

      <section className="relative z-10 mx-auto -mt-16 max-w-6xl px-4">
        <form onSubmit={onSubmit} className="hard">
          <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
            <fieldset disabled={busy} className="border-b-2 border-navy p-5 sm:p-6 lg:border-b-0 lg:border-r-2">
              <legend className="contents">
                <span className="label text-brand-dark">01 · Language in the video</span>
              </legend>
              <div role="radiogroup" aria-label="Spoken language" className="seg-group mt-4">
                {languages.map((l) => (
                  <button
                    key={l.code}
                    type="button"
                    role="radio"
                    aria-checked={l.code === source}
                    onClick={() => setSource(l.code)}
                    className="seg text-base"
                  >
                    {l.name}
                  </button>
                ))}
              </div>
              <p className="mt-4 text-sm text-muted">
                Pick the language actually spoken. Transcription runs in that language, so a wrong choice gives a wrong
                transcript.
              </p>
            </fieldset>

            <div className="p-5 sm:p-6">
              <p className="label text-brand-dark">02 · Your video</p>
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!busy) setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                className={`film mt-4 block cursor-pointer focus-within:outline focus-within:outline-4 focus-within:outline-brand ${
                  busy ? "pointer-events-none opacity-60" : ""
                }`}
              >
                <input
                  type="file"
                  accept="video/mp4,video/quicktime,video/webm"
                  disabled={busy}
                  onChange={(e) => choose(e.target.files?.[0] ?? null)}
                  className="sr-only"
                />
                <span
                  className={`flex flex-col items-center justify-center border-2 border-dashed px-4 py-8 text-center text-white transition ${
                    dragging ? "border-white bg-brand" : "border-brand-light bg-navy-2 hover:bg-[#173372]"
                  }`}
                >
                  <UploadIcon className="text-4xl text-brand-light" />
                  {file ? (
                    <>
                      <span className="mt-3 max-w-full break-all text-base font-semibold">{file.name}</span>
                      <span className="mt-1 text-sm text-[#c9def2]">{formatBytes(file.size)} · click to choose a different file</span>
                    </>
                  ) : (
                    <>
                      <span className="mt-3 text-base font-semibold">Drop your video here, or click to browse</span>
                      <span className="mt-1 text-sm text-[#c9def2]">MP4, MOV or WebM</span>
                    </>
                  )}
                </span>
              </label>

              {phase === "uploading" && (
                <div className="mt-4" aria-label="Upload progress">
                  <div className="h-4 border-2 border-navy bg-white">
                    <div className="h-full bg-brand transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
                  </div>
                  <p className="mt-2 text-sm text-ink">Uploading… {Math.round(progress * 100)}%</p>
                </div>
              )}
              {status && <p className="mt-4 text-sm text-ink">{status}</p>}

              {error && (
                <p role="alert" className="mt-4 flex items-start gap-2 border-2 border-danger-dark bg-danger-tint px-3 py-2 text-sm text-danger-dark">
                  <AlertIcon className="mt-0.5 shrink-0 text-base" /> {error}
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-col gap-4 border-t-2 border-navy bg-brand-tint px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <p className="label text-muted">Up to about 10 minutes · 500 MB · English output</p>
            <button type="submit" disabled={!canSubmit} className="btn-hard px-8 py-3 text-base">
              Create recipe
            </button>
          </div>
        </form>

        <ol className="mt-10 grid gap-5 pb-4 md:grid-cols-3" aria-label="How it works">
          {HOW_IT_WORKS.map((s) => (
            <li key={s.n} className="hard-sm p-5">
              <span className="font-mono text-3xl font-bold text-brand">{s.n}</span>
              <h2 className="mt-2 text-xl font-bold">{s.title}</h2>
              <p className="mt-1 text-base text-ink">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
