import type { Alignment, Ingredient } from "../api/types";

export function formatTime(sec: number | null | undefined): string {
  if (sec == null || Number.isNaN(sec)) return "";
  const total = Math.max(0, Math.round(sec));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatRange(start: number | null, end: number | null): string {
  if (start == null && end == null) return "";
  if (start == null || end == null || formatTime(start) === formatTime(end)) return formatTime(start ?? end);
  return `${formatTime(start)}–${formatTime(end)}`;
}

export interface QuantityDisplay {
  text: string;
  tone: "ok" | "estimate" | "suggested" | "missing";
  note: string | null;
}

type QuantityFields = Pick<Ingredient, "quantity" | "unit" | "quantity_status" | "quantity_evidence"> &
  Partial<Pick<Ingredient, "estimate_basis">>;

/**
 * Said amounts, video estimates and suggested amounts are always visually and verbally distinct.
 * An estimate is never shown without "≈", and missing quantities are said plainly.
 */
export function describeQuantity(i: QuantityFields): QuantityDisplay {
  const amount = [i.quantity, i.unit].filter((v) => v != null && v !== "").join(" ");
  if (i.quantity_status === "stated" && amount) {
    return { text: amount, tone: "ok", note: i.quantity_evidence ? `Said: “${i.quantity_evidence}”` : null };
  }
  if (i.quantity_status === "visual_estimate" && amount) {
    const why = i.estimate_basis ? `: ${i.estimate_basis}` : "";
    return { text: `≈ ${amount}`, tone: "estimate", note: `Estimated from the video, not said${why}` };
  }
  if (i.quantity_status === "suggested" && amount) {
    const why = i.estimate_basis ? `: ${i.estimate_basis}` : "";
    return { text: `≈ ${amount}`, tone: "suggested", note: `Suggested typical amount, not said or shown${why}` };
  }
  return { text: "Quantity not stated", tone: "missing", note: "Check the video or adjust to taste" };
}

export const ALIGNMENT_LABELS: Record<Alignment, { label: string; tone: "good" | "neutral" | "info" | "warn" }> = {
  confirmed: { label: "Speech and video agree", tone: "good" },
  speech_only: { label: "From speech only", tone: "neutral" },
  visual_only: { label: "Seen in video, not said", tone: "info" },
  conflict: { label: "Speech and video disagree", tone: "warn" },
};

export function countReviewItems(recipe: { ingredients: Pick<Ingredient, "needs_review">[]; steps: { uncertain: boolean }[] }): number {
  return recipe.ingredients.filter((i) => i.needs_review).length + recipe.steps.filter((s) => s.uncertain).length;
}
