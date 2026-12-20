import type { ReactNode } from "react";
import type { RecipeResponse } from "../api/types";
import { countReviewItems, formatRange, formatTime } from "../lib/format";
import IngredientList from "./IngredientList";
import StepCard from "./StepCard";
import { AlertIcon, BowlIcon, CheckIcon, ClockIcon } from "./icons";

interface Props {
  data: RecipeResponse;
  sourceLanguageName: string;
  durationSec?: number;
}

function Fact({ icon, label, value }: { icon: ReactNode; label: string; value: string | number }) {
  return (
    <div className="flex-1 border-l border-line px-4 py-3 first:border-l-0">
      <p className="label flex items-center gap-2 text-muted">
        <span className="text-base text-brand">{icon}</span> {label}
      </p>
      <p className="mt-1 text-lg font-semibold text-navy">{value}</p>
    </div>
  );
}

export default function RecipeView({ data, sourceLanguageName, durationSec }: Props) {
  const { recipe, transcript, frames } = data;
  const reviewCount = countReviewItems(recipe);
  const steps = [...recipe.steps].sort((a, b) => a.order - b.order);

  return (
    <article className="mt-6 space-y-10">
      <header className="panel">
        <div className="p-6 sm:p-8">
          <p className="label inline-flex items-center gap-2 text-brand-dark">
            Spoken in {sourceLanguageName} · recipe in English
          </p>
          <h2 className="mt-3 text-4xl font-bold leading-tight sm:text-5xl">{recipe.title}</h2>
          {reviewCount > 0 && (
            <p className="mt-5 flex items-start gap-3 border border-warn-line bg-warn-tint px-4 py-3 text-base text-warn-dark">
              <AlertIcon className="mt-1 shrink-0 text-lg" />
              <span>
                {reviewCount} {reviewCount === 1 ? "item needs" : "items need"} review. We mark anything the video did not
                clearly say or show instead of guessing.
              </span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap border-t border-line bg-[#f4f9fd]">
          <Fact icon={<BowlIcon />} label="Ingredients" value={recipe.ingredients.length} />
          <Fact icon={<CheckIcon />} label="Steps" value={steps.length} />
          {durationSec ? <Fact icon={<ClockIcon />} label="Video length" value={formatTime(durationSec)} /> : null}
        </div>
      </header>

      <nav aria-label="Recipe sections" className="panel sticky top-3 z-20 flex w-fit gap-1 p-1">
        {[
          ["#ingredients", "Ingredients"],
          ["#steps", "Steps"],
          ["#transcript", "Transcript"],
        ].map(([href, label]) => (
          <a key={href} href={href} className="label px-4 py-2 text-ink hover:bg-brand-tint hover:text-brand-dark">
            {label}
          </a>
        ))}
      </nav>

      {recipe.warnings.length > 0 && (
        <section aria-label="Warnings" className="panel p-5">
          <h3 className="flex items-center gap-2 text-xl font-semibold">
            <AlertIcon className="text-warn-dark" /> Warnings
          </h3>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-base text-ink marker:text-warn-dark">
            {recipe.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </section>
      )}

      <section id="ingredients" aria-label="Ingredients" className="scroll-mt-20">
        <h3 className="mb-4 text-3xl font-bold">Ingredients</h3>
        <IngredientList ingredients={recipe.ingredients} frames={frames} />
      </section>

      <section id="steps" aria-label="Steps" className="scroll-mt-20">
        <h3 className="mb-5 text-3xl font-bold">Steps</h3>
        {steps.length === 0 ? (
          <p className="text-muted">No steps were identified.</p>
        ) : (
          <ol className="relative space-y-6 before:absolute before:bottom-4 before:left-[21px] before:top-4 before:w-0.5 before:bg-brand/40">
            {steps.map((s) => (
              <StepCard key={s.order} step={s} frames={frames} sourceLanguageName={sourceLanguageName} />
            ))}
          </ol>
        )}
      </section>

      <section id="transcript" aria-label="Transcript" className="scroll-mt-20">
        <details className="panel p-5">
          <summary className="cursor-pointer text-xl font-semibold text-navy">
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
    </article>
  );
}
