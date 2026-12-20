import type { RecipeResponse } from "../api/types";
import { countReviewItems, formatRange, formatTime } from "../lib/format";
import IngredientList from "./IngredientList";
import StepCard from "./StepCard";
import TimelineStrip from "./TimelineStrip";
import { AlertIcon, ClockIcon } from "./icons";

interface Props {
  data: RecipeResponse;
  sourceLanguageName: string;
  durationSec?: number;
}

function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="border-l-4 border-brand-light pl-4">
      <p className="font-mono text-4xl font-bold leading-none text-white sm:text-5xl">{value}</p>
      <p className="label mt-2 text-brand-light">{label}</p>
    </div>
  );
}

export default function RecipeView({ data, sourceLanguageName, durationSec }: Props) {
  const { recipe, transcript, frames } = data;
  const reviewCount = countReviewItems(recipe);
  const steps = [...recipe.steps].sort((a, b) => a.order - b.order);

  // Prefer the real video length; otherwise use the latest time we know about.
  const timeline = Math.max(
    durationSec ?? 0,
    ...steps.map((s) => s.end_sec ?? 0),
    ...frames.map((f) => f.timestamp),
    ...transcript.segments.map((s) => s.end),
  );

  return (
    <article>
      <header className="hero-band">
        <div className="mx-auto max-w-6xl px-4 pb-12 pt-10">
          <p className="label text-brand-light">
            Spoken in {sourceLanguageName} · recipe in English
          </p>
          <h2 className="mt-3 max-w-4xl text-balance text-4xl font-bold leading-[1.05] text-white sm:text-6xl">
            {recipe.title}
          </h2>
          <div className="mt-8 flex flex-wrap gap-x-10 gap-y-5">
            <Stat value={recipe.ingredients.length} label="Ingredients" />
            <Stat value={steps.length} label="Steps" />
            {durationSec ? <Stat value={formatTime(durationSec)} label="Video length" /> : null}
          </div>
          {reviewCount > 0 && (
            <p className="hatch mt-8 flex max-w-3xl items-start gap-3 px-4 py-3 text-base">
              <AlertIcon className="mt-1 shrink-0 text-lg" />
              <span>
                {reviewCount} {reviewCount === 1 ? "item needs" : "items need"} review. We mark anything the video did not
                clearly say or show instead of guessing.
              </span>
            </p>
          )}
        </div>
      </header>

      <div className="mx-auto max-w-6xl space-y-10 px-4 py-8">
        <TimelineStrip frames={frames} steps={steps} durationSec={timeline} />

        <nav aria-label="Recipe sections" className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <span className="label text-muted">Jump to</span>
          {[
            ["#ingredients", "Ingredients"],
            ["#steps", "Steps"],
            ["#transcript", "Transcript"],
          ].map(([href, label]) => (
            <a key={href} href={href} className="label border-b-2 border-brand pb-0.5 text-brand-dark hover:bg-brand-tint">
              {label}
            </a>
          ))}
        </nav>

        {recipe.warnings.length > 0 && (
          <section aria-label="Warnings" className="hatch p-5">
            <h3 className="flex items-center gap-2 text-xl font-bold text-warn-dark">
              <AlertIcon /> Warnings
            </h3>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-base marker:text-warn-dark">
              {recipe.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </section>
        )}

        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
          <section id="steps" aria-label="Steps" className="order-2 scroll-mt-6 lg:order-1">
            <h3 className="mb-5 text-3xl font-bold">Steps</h3>
            {steps.length === 0 ? (
              <p className="text-muted">No steps were identified.</p>
            ) : (
              <ol className="space-y-5">
                {steps.map((s) => (
                  <StepCard key={s.order} step={s} frames={frames} sourceLanguageName={sourceLanguageName} />
                ))}
              </ol>
            )}
          </section>

          <section
            id="ingredients"
            aria-label="Ingredients"
            className="order-1 scroll-mt-6 lg:sticky lg:top-4 lg:order-2"
          >
            <div className="hard max-h-[calc(100vh-2rem)] overflow-y-auto">
              <div className="flex items-baseline justify-between bg-navy px-4 py-3">
                <h3 className="text-2xl font-bold text-white">Ingredients</h3>
                <span className="label text-brand-light">{recipe.ingredients.length} items</span>
              </div>
              <IngredientList ingredients={recipe.ingredients} frames={frames} />
            </div>
          </section>
        </div>

        <section id="transcript" aria-label="Transcript" className="scroll-mt-6">
          <details className="hard-sm p-5">
            <summary className="cursor-pointer text-xl font-bold text-navy">
              Original transcript ({sourceLanguageName})
            </summary>
            <ul className="mt-4 space-y-3 text-base">
              {transcript.segments.map((seg, i) => (
                <li key={i} className="flex gap-4">
                  <span className="label inline-flex w-28 shrink-0 items-start gap-1.5 pt-1.5 text-muted">
                    <ClockIcon className="text-base" /> {formatRange(seg.start, seg.end)}
                  </span>
                  <span className="text-ink" lang={transcript.languageCode ?? undefined}>
                    {seg.text}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        </section>
      </div>
    </article>
  );
}
