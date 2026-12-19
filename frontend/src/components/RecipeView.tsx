import type { RecipeResponse } from "../api/types";
import { countReviewItems, formatRange } from "../lib/format";
import IngredientList from "./IngredientList";
import StepCard from "./StepCard";

interface Props {
  data: RecipeResponse;
  sourceLanguageName: string;
}

export default function RecipeView({ data, sourceLanguageName }: Props) {
  const { recipe, transcript, frames } = data;
  const reviewCount = countReviewItems(recipe);
  const steps = [...recipe.steps].sort((a, b) => a.order - b.order);

  return (
    <article className="mt-6 space-y-8">
      <header>
        <h2 className="text-2xl font-semibold">{recipe.title}</h2>
        <p className="mt-1 text-sm text-stone-600">
          Spoken in {sourceLanguageName} · recipe in English
        </p>
        {reviewCount > 0 && (
          <p className="mt-3 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {reviewCount} {reviewCount === 1 ? "item needs" : "items need"} review. We mark anything the video did not
            clearly say or show instead of guessing.
          </p>
        )}
      </header>

      {recipe.warnings.length > 0 && (
        <section aria-label="Warnings">
          <h3 className="text-lg font-semibold">Warnings</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-stone-700">
            {recipe.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </section>
      )}

      <section aria-label="Ingredients">
        <h3 className="mb-2 text-lg font-semibold">Ingredients</h3>
        <IngredientList ingredients={recipe.ingredients} />
      </section>

      <section aria-label="Steps">
        <h3 className="mb-2 text-lg font-semibold">Steps</h3>
        {steps.length === 0 ? (
          <p className="text-sm text-stone-600">No steps were identified.</p>
        ) : (
          <ol className="space-y-3">
            {steps.map((s) => (
              <StepCard key={s.order} step={s} frames={frames} sourceLanguageName={sourceLanguageName} />
            ))}
          </ol>
        )}
      </section>

      <section aria-label="Transcript">
        <details className="rounded border border-stone-200 bg-white p-3">
          <summary className="cursor-pointer font-medium">Original transcript ({sourceLanguageName})</summary>
          <ul className="mt-3 space-y-2 text-sm">
            {transcript.segments.map((seg, i) => (
              <li key={i} className="flex gap-3">
                <span className="w-20 shrink-0 text-stone-500">{formatRange(seg.start, seg.end)}</span>
                <span lang={transcript.languageCode ?? undefined}>{seg.text}</span>
              </li>
            ))}
          </ul>
        </details>
      </section>
    </article>
  );
}
