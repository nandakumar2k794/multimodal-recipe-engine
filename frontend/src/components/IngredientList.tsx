import type { Ingredient } from "../api/types";
import { describeQuantity } from "../lib/format";
import Badge from "./Badge";

export default function IngredientList({ ingredients }: { ingredients: Ingredient[] }) {
  if (ingredients.length === 0) {
    return <p className="text-sm text-stone-600">No ingredients were identified.</p>;
  }
  return (
    <ul className="divide-y divide-stone-200 rounded border border-stone-200 bg-white">
      {ingredients.map((ing, idx) => {
        const q = describeQuantity(ing);
        return (
          <li key={`${ing.name}-${idx}`} className="flex flex-wrap items-baseline justify-between gap-2 px-3 py-2">
            <div>
              <span className="font-medium">{ing.name}</span>
              {ing.original_text && ing.original_text.toLowerCase() !== ing.name.toLowerCase() && (
                <span className="ml-2 text-sm text-stone-600" lang="und">
                  ({ing.original_text})
                </span>
              )}
              {q.note && <p className="text-xs text-stone-500">{q.note}</p>}
            </div>
            <div className="flex items-center gap-2">
              <span className={q.tone === "missing" ? "text-sm italic text-stone-500" : "text-sm"}>{q.text}</span>
              {q.tone === "missing" && <Badge tone="warn">Needs review</Badge>}
              {q.tone === "estimate" && <Badge tone="info">Estimate</Badge>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
