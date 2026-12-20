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
    return <p className="text-sm text-slate-400">No ingredients were identified.</p>;
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2">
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
            className={`glass rounded-2xl p-4 transition hover:-translate-y-0.5 hover:border-amber-300/40 ${
              missing || approximate ? "border-dashed" : ""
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
                      : q.tone === "estimate"
                        ? "font-display text-xl italic text-sky-200"
                        : q.tone === "suggested"
                          ? "font-display text-xl italic text-slate-200"
                          : "font-display text-xl text-gradient-ember"
                  }
                >
                  {q.text}
                </span>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {missing && <Badge tone="warn">Needs review</Badge>}
              {q.tone === "estimate" && <Badge tone="info">Estimated from video</Badge>}
              {q.tone === "suggested" && <Badge tone="neutral">Suggested amount</Badge>}
              {q.note && <p className="text-xs text-slate-400">{q.note}</p>}
            </div>
            {evidence.length > 0 && (
              <div className="mt-3 flex gap-2">
                {evidence.map((f) => (
                  <a key={f.index} href={f.url} target="_blank" rel="noreferrer" className="block">
                    <img
                      src={f.url}
                      alt={f.observation?.description || `Frame at ${formatTime(f.timestamp)} used for this estimate`}
                      loading="lazy"
                      className="h-12 w-20 rounded-md border border-white/15 object-cover"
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
