import type { RecipeResponse } from "../api/types";
import { countReviewItems, formatRange, formatTime } from "../lib/format";
import IngredientList from "./IngredientList";
import StepCard from "./StepCard";
import { AlertIcon, ClockIcon, SnowflakeIcon } from "./icons";

interface Props {
  data: RecipeResponse;
  sourceLanguageName: string;
  durationSec?: number;
}

function Stat({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="rounded-xl bg-night-950/40 px-4 py-2 text-center">
      <div className="font-display text-xl text-amber-200">{value}</div>
      <div className="text-xs uppercase tracking-wider text-slate-400">{label}</div>
    </div>
  );
}

export default function RecipeView({ data, sourceLanguageName, durationSec }: Props) {
  const { recipe, transcript, frames } = data;
  const reviewCount = countReviewItems(recipe);
  const steps = [...recipe.steps].sort((a, b) => a.order - b.order);

  return (
    <article className="mt-6 space-y-10">
      <header className="glass-strong relative overflow-hidden rounded-3xl p-6 sm:p-8">
        <SnowflakeIcon className="pointer-events-none absolute -right-6 -top-6 text-[9rem] text-white/5" />
        <p className="text-sm font-medium text-amber-300">
          Spoken in {sourceLanguageName} · recipe in English
        </p>
        <h2 className="mt-2 font-display text-4xl leading-tight text-slate-50 sm:text-5xl">{recipe.title}</h2>
        <div className="mt-6 flex flex-wrap gap-3">
          <Stat value={recipe.ingredients.length} label="Ingredients" />
          <Stat value={steps.length} label="Steps" />
          {durationSec ? <Stat value={formatTime(durationSec)} label="Video length" /> : null}
        </div>
        {reviewCount > 0 && (
          <p className="mt-6 flex items-start gap-3 rounded-xl border border-amber-300/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
            <AlertIcon className="mt-0.5 shrink-0 text-lg text-amber-300" />
            <span>
              {reviewCount} {reviewCount === 1 ? "item needs" : "items need"} review. We mark anything the video did not
              clearly say or show instead of guessing.
            </span>
          </p>
        )}
      </header>

      <nav
        aria-label="Recipe sections"
        className="glass sticky top-3 z-20 mx-auto flex w-fit gap-1 rounded-full p-1 text-sm"
      >
        {[
          ["#ingredients", "Ingredients"],
          ["#steps", "Steps"],
          ["#transcript", "Transcript"],
        ].map(([href, label]) => (
          <a
            key={href}
            href={href}
            className="rounded-full px-4 py-1.5 text-slate-200 hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
          >
            {label}
          </a>
        ))}
      </nav>

      {recipe.warnings.length > 0 && (
        <section aria-label="Warnings" className="glass rounded-2xl p-5">
          <h3 className="flex items-center gap-2 font-display text-xl text-slate-50">
            <AlertIcon className="text-amber-300" /> Warnings
          </h3>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-slate-300 marker:text-amber-300">
            {recipe.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </section>
      )}

      <section id="ingredients" aria-label="Ingredients" className="scroll-mt-20">
        <h3 className="mb-4 font-display text-3xl text-slate-50">Ingredients</h3>
        <IngredientList ingredients={recipe.ingredients} frames={frames} />
      </section>

      <section id="steps" aria-label="Steps" className="scroll-mt-20">
        <h3 className="mb-5 font-display text-3xl text-slate-50">Steps</h3>
        {steps.length === 0 ? (
          <p className="text-sm text-slate-400">No steps were identified.</p>
        ) : (
          <ol className="relative space-y-6 before:absolute before:bottom-4 before:left-5 before:top-4 before:w-px before:bg-gradient-to-b before:from-amber-300/60 before:via-white/15 before:to-transparent">
            {steps.map((s) => (
              <StepCard key={s.order} step={s} frames={frames} sourceLanguageName={sourceLanguageName} />
            ))}
          </ol>
        )}
      </section>

      <section id="transcript" aria-label="Transcript" className="scroll-mt-20">
        <details className="glass rounded-2xl p-5">
          <summary className="cursor-pointer font-display text-xl text-slate-50">
            Original transcript ({sourceLanguageName})
          </summary>
          <ul className="mt-4 space-y-3 text-sm">
            {transcript.segments.map((seg, i) => (
              <li key={i} className="flex gap-4">
                <span className="inline-flex w-24 shrink-0 items-start gap-1 text-slate-400">
                  <ClockIcon className="mt-0.5" /> {formatRange(seg.start, seg.end)}
                </span>
                <span className="text-slate-200" lang={transcript.languageCode ?? undefined}>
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
