import type { Frame, Ingredient } from "../api/types";
import { describeQuantity, formatTime } from "../lib/format";
import Badge from "./Badge";

interface Props {
  ingredients: Ingredient[];
  frames?: Frame[];
}

const MAX_EVIDENCE_THUMBS = 2;

/** Little square that shows at a glance how an amount is known: solid = said, dashed = estimated, hatched = unknown. */
function Marker({ tone }: { tone: "ok" | "estimate" | "suggested" | "missing" }) {
  const style =
    tone === "ok"
      ? "bg-brand"
      : tone === "missing"
        ? "hatch"
        : "border-2 border-dashed border-brand bg-white";
  return <span aria-hidden="true" className={`mt-[7px] inline-block h-3 w-3 shrink-0 ${style}`} />;
}

/** Cookbook-style ledger: name, dotted leader, amount. One row per ingredient. */
export default function IngredientList({ ingredients, frames = [] }: Props) {
  if (ingredients.length === 0) {
    return <p className="px-4 py-3 text-muted">No ingredients were identified.</p>;
  }
  return (
    <>
      <ul className="divide-y divide-line">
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
            <li key={`${ing.name}-${idx}`} className="flex gap-3 px-4 py-3">
              <Marker tone={q.tone} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-base font-semibold capitalize text-navy">{ing.name}</span>
                  <span className="leader" aria-hidden="true" />
                  <span
                    className={`shrink-0 text-right ${
                      missing
                        ? "text-sm italic text-muted"
                        : approximate
                          ? "text-base font-medium italic text-muted"
                          : "text-lg font-bold text-brand"
                    }`}
                  >
                    {q.text}
                  </span>
                </div>
                {ing.original_text && ing.original_text.toLowerCase() !== ing.name.toLowerCase() && (
                  <span className="mt-1 inline-block bg-brand-tint px-2 py-0.5 text-base text-brand-dark" lang="und">
                    {ing.original_text}
                  </span>
                )}
                <div className="mt-1.5 flex flex-wrap items-center gap-2">
                  {missing && <Badge tone="warn">Needs review</Badge>}
                  {q.tone === "estimate" && <Badge tone="info">Estimated from video</Badge>}
                  {q.tone === "suggested" && <Badge tone="neutral">Suggested amount</Badge>}
                </div>
                {q.note && <p className="mt-1.5 text-sm text-muted">{q.note}</p>}
                {evidence.length > 0 && (
                  <div className="mt-2 flex gap-2">
                    {evidence.map((f) => (
                      <a key={f.index} href={f.url} target="_blank" rel="noreferrer" className="block">
                        <img
                          src={f.url}
                          alt={f.observation?.description || `Frame at ${formatTime(f.timestamp)} used for this estimate`}
                          loading="lazy"
                          className="h-12 w-20 border-2 border-navy object-cover"
                        />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <div className="label flex flex-wrap gap-x-4 gap-y-1 border-t-2 border-navy bg-brand-tint px-4 py-2.5 text-muted">
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 bg-brand" /> Said
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 border-2 border-dashed border-brand bg-white" /> Estimated
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="hatch inline-block h-2.5 w-2.5" /> Not stated
        </span>
      </div>
    </>
  );
}
