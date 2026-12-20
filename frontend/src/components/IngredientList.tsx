import type { Ingredient } from "../api/types";
import { describeQuantity } from "../lib/format";
import Badge from "./Badge";

export default function IngredientList({ ingredients }: { ingredients: Ingredient[] }) {
  if (ingredients.length === 0) {
    return <p className="text-sm text-slate-400">No ingredients were identified.</p>;
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
      {ingredients.map((ing, idx) => {
        const q = describeQuantity(ing);
        const missing = q.tone === "missing";
        return (
          <li
            key={`${ing.name}-${idx}`}
            className={`glass rounded-2xl p-4 transition hover:-translate-y-0.5 hover:border-amber-300/40 ${
              missing ? "border-dashed" : ""
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="block text-lg font-medium capitalize text-slate-50">{ing.name}</span>
                {ing.original_text && ing.original_text.toLowerCase() !== ing.name.toLowerCase() && (
                  <span className="mt-0.5 inline-block rounded-md bg-amber-300/10 px-2 py-0.5 text-sm text-amber-200" lang="und">
                    {ing.original_text}
                  </span>
                )}
              </div>
              <div className="shrink-0 text-right">
                <span
                  className={
                    missing
                      ? "text-sm italic text-slate-400"
                      : "font-display text-xl text-gradient-ember"
                  }
                >
                  {q.text}
                </span>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {missing && <Badge tone="warn">Needs review</Badge>}
              {q.tone === "estimate" && <Badge tone="info">Estimate</Badge>}
              {q.note && <p className="text-xs text-slate-400">{q.note}</p>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
