import type { Frame, Ingredient } from "../api/types";
import { describeQuantity, formatTime } from "../lib/format";
import Badge from "./Badge";

interface Props {
  ingredients: Ingredient[];
  frames?: Frame[];
}

const MAX_EVIDENCE_THUMBS = 2;

export default function IngredientList({ ingredients, frames = [] }: Props) {
  if (ingredients.length === 0) {
    return <p className="text-muted">No ingredients were identified.</p>;
  }
  return (
    <ul className="grid gap-4 sm:grid-cols-2">
      {ingredients.map((ing, idx) => {
        const q = describeQuantity(ing);
        const missing = q.tone === "missing";
        const approximate = q.tone === "estimate" || q.tone === "suggested";
        const evidence =
          q.tone === "estimate"
            ? ing.estimate_frame_refs
                .map((i) => frames.find((f) => f.index === i))
                .filter((f): f is Frame => f !== undefined && Boolean(f.url))
                .slice(0, MAX_EVIDENCE_THUMBS)
            : [];
        return (
          <li
            key={`${ing.name}-${idx}`}
            className={`panel p-4 ${missing || approximate ? "border-dashed border-[#8fb7da]" : ""}`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <span className="block text-lg font-semibold capitalize text-navy">{ing.name}</span>
                {ing.original_text && ing.original_text.toLowerCase() !== ing.name.toLowerCase() && (
                  <span className="mt-1 inline-block bg-brand-tint px-2 py-0.5 text-base text-brand-dark" lang="und">
                    {ing.original_text}
                  </span>
                )}
              </div>
              <span
                className={`shrink-0 text-right ${
                  missing
                    ? "text-sm italic text-muted"
                    : approximate
                      ? "text-xl font-medium italic text-muted"
                      : "text-xl font-semibold text-brand"
                }`}
              >
                {q.text}
              </span>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {missing && <Badge tone="warn">Needs review</Badge>}
              {q.tone === "estimate" && <Badge tone="info">Estimated from video</Badge>}
              {q.tone === "suggested" && <Badge tone="neutral">Suggested amount</Badge>}
            </div>
            {q.note && <p className="mt-2 text-sm text-muted">{q.note}</p>}
            {evidence.length > 0 && (
              <div className="mt-3 flex gap-2">
                {evidence.map((f) => (
                  <a key={f.index} href={f.url} target="_blank" rel="noreferrer" className="block">
                    <img
                      src={f.url}
                      alt={f.observation?.description || `Frame at ${formatTime(f.timestamp)} used for this estimate`}
                      loading="lazy"
                      className="h-14 w-24 border border-line object-cover"
                    />
                  </a>
                ))}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
