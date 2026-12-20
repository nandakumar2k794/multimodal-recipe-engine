import { EDGE_BY_ID, NODE_BY_ID } from "./architecture";
import type { Check, Overlay, PacketTone, Point, Scenario, StateEntry, Step } from "./types";

// ---- geometry ----------------------------------------------------------------------------------

export function polylineLength(points: Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
  }
  return total;
}

/** The point `distance` units along the polyline, clamped to its ends. */
export function pointAt(points: Point[], distance: number): Point {
  if (points.length === 0) return [0, 0];
  if (distance <= 0) return points[0];
  let remaining = distance;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    const seg = Math.hypot(x1 - x0, y1 - y0);
    if (remaining <= seg) {
      const f = seg === 0 ? 0 : remaining / seg;
      return [x0 + (x1 - x0) * f, y0 + (y1 - y0) * f];
    }
    remaining -= seg;
  }
  return points[points.length - 1];
}

export function easeInOut(p: number): number {
  const c = Math.min(1, Math.max(0, p));
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

export function toPointsAttr(points: Point[]): string {
  return points.map(([x, y]) => `${x},${y}`).join(" ");
}

// ---- timeline ----------------------------------------------------------------------------------

export interface ActivePacket {
  key: string;
  edge: string;
  x: number;
  y: number;
  /** 0 to 1 along the edge, before easing. Used for fading at both ends. */
  progress: number;
  label?: string;
  tone: PacketTone;
}

/** Everything that is travelling at time `t` (ms from the start of the step). */
export function packetsAt(step: Step, t: number): ActivePacket[] {
  const out: ActivePacket[] = [];
  step.actions.forEach((action, ai) => {
    const edge = EDGE_BY_ID[action.edge];
    if (!edge) return;
    const pts = action.reverse ? [...edge.points].reverse() : edge.points;
    const length = polylineLength(pts);
    const count = Math.max(1, action.count ?? 1);
    const gap = action.gap ?? 0;
    for (let i = 0; i < count; i++) {
      const start = action.at + i * gap;
      const progress = (t - start) / action.dur;
      if (progress <= 0 || progress >= 1) continue;
      const [x, y] = pointAt(pts, easeInOut(progress) * length);
      out.push({
        key: `${ai}-${i}`,
        edge: action.edge,
        x,
        y,
        progress,
        label: action.label && i === 0 ? action.label : undefined,
        tone: action.tone ?? "data",
      });
    }
  });
  return out;
}

export function overlaysAt(step: Step, t: number): Overlay[] {
  return (step.overlays ?? []).filter((o) => t >= o.at && t < o.at + o.dur);
}

export function checksAt(step: Step, t: number): Check[] {
  return (step.checks ?? []).filter((c) => t >= c.at);
}

/** The step's last moving or appearing thing, used to confirm a step is fully timed. */
export function stepEnd(step: Step): number {
  let end = 0;
  for (const a of step.actions) end = Math.max(end, a.at + (Math.max(1, a.count ?? 1) - 1) * (a.gap ?? 0) + a.dur);
  for (const o of step.overlays ?? []) end = Math.max(end, o.at + o.dur);
  for (const c of step.checks ?? []) end = Math.max(end, c.at);
  for (const s of step.state ?? []) end = Math.max(end, s.at);
  return end;
}

export interface VisibleState {
  status: string | null;
  s3: StateEntry[];
  ddb: StateEntry[];
}

/** Accumulated state after the earlier steps, plus whatever the current step has produced by time `t`. */
export function stateAt(scenario: Scenario, stepIndex: number, t: number): VisibleState {
  const entries: StateEntry[] = [...(scenario.initial ?? [])];
  scenario.steps.forEach((step, i) => {
    if (i > stepIndex) return;
    for (const e of step.state ?? []) {
      if (i < stepIndex || t >= e.at) entries.push(e);
    }
  });
  const latest = new Map<string, StateEntry>();
  for (const e of entries) {
    const key = `${e.store}:${e.id}`;
    if (latest.has(key)) latest.delete(key); // re-insert so the newest update sorts last
    latest.set(key, e);
  }
  const all = [...latest.values()];
  const statusEntry = all.filter((e) => e.store === "status").pop();
  return {
    status: statusEntry ? statusEntry.text : null,
    s3: all.filter((e) => e.store === "s3"),
    ddb: all.filter((e) => e.store === "ddb"),
  };
}

// ---- integrity (used by tests, and cheap enough to run in development) -----------------------------

export function validateScenario(scenario: Scenario): string[] {
  const problems: string[] = [];
  scenario.steps.forEach((step) => {
    const where = `${scenario.id}/${step.id}`;
    for (const n of step.focus) if (!NODE_BY_ID[n]) problems.push(`${where}: unknown focus node ${n}`);
    for (const e of step.edges) if (!EDGE_BY_ID[e]) problems.push(`${where}: unknown lit edge ${e}`);
    for (const a of step.actions) {
      if (!EDGE_BY_ID[a.edge]) problems.push(`${where}: action uses unknown edge ${a.edge}`);
      if (!step.edges.includes(a.edge)) problems.push(`${where}: edge ${a.edge} moves data but is not lit`);
      if (a.dur <= 0) problems.push(`${where}: action on ${a.edge} has no duration`);
    }
    for (const o of step.overlays ?? []) if (!NODE_BY_ID[o.node]) problems.push(`${where}: overlay on unknown node ${o.node}`);
    if (stepEnd(step) > step.duration) problems.push(`${where}: content ends at ${stepEnd(step)} ms, after the ${step.duration} ms step`);
    if (!step.narration || !step.title) problems.push(`${where}: missing title or narration`);
  });
  return problems;
}
