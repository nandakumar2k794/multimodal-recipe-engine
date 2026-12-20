import { NODE_BY_ID } from "./architecture";
import { SCENARIO_BY_ID } from "./scenarios";
import type { StartPoint } from "./useSimulation";

export interface DeepLink {
  tab: string;
  start?: StartPoint;
  node: string | null;
  notes: boolean;
  /** A video to follow in live mode. */
  video: string | null;
}

const VIDEO_ID = /^[0-9a-f]{32}$/;

/**
 * Reads a link such as /simulator?scenario=journey&step=6&t=4000&paused=1&node=s3&notes=1.
 * Every part is optional and anything invalid falls back to the default, so a bad link never breaks the page.
 *   scenario  journey | failure | trust | live
 *   step      1-based step number
 *   t         milliseconds into the step
 *   paused    1 to hold the animation at that moment
 *   node      open a service's details
 *   notes     1 to open the talking points
 *   video     a 32-character video ID: opens live mode and follows that video
 */
export function parseDeepLink(search: string): DeepLink {
  const q = new URLSearchParams(search);
  const wanted = q.get("scenario");
  const videoParam = q.get("video");
  const video = videoParam && VIDEO_ID.test(videoParam) ? videoParam : null;
  const known = wanted === "live" || (wanted !== null && Object.hasOwn(SCENARIO_BY_ID, wanted));
  // A video link with no scenario means "show me this video live".
  const tab = known ? (wanted as string) : video && wanted === null ? "live" : "journey";
  const steps = tab === "live" ? 1 : SCENARIO_BY_ID[tab].steps.length;

  const stepParam = Number(q.get("step"));
  const stepIndex = Number.isFinite(stepParam) && stepParam >= 1 ? Math.min(Math.floor(stepParam), steps) - 1 : 0;
  const tParam = Number(q.get("t"));
  const hasStart = q.has("step") || q.has("t") || q.has("paused");
  const nodeParam = q.get("node");

  return {
    tab,
    start: hasStart
      ? { step: stepIndex, t: Number.isFinite(tParam) && tParam > 0 ? tParam : 0, paused: q.get("paused") === "1" }
      : undefined,
    node: nodeParam && Object.hasOwn(NODE_BY_ID, nodeParam) ? nodeParam : null,
    notes: q.get("notes") === "1",
    video,
  };
}
