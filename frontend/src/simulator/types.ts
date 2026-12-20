export type NodeKind = "client" | "edge" | "compute" | "orchestrator" | "storage" | "ai";

export type IconName =
  | "browser"
  | "hosting"
  | "gateway"
  | "lambda"
  | "workflow"
  | "bucket"
  | "database"
  | "wave"
  | "brain"
  | "alert";

export type Point = [number, number];

export interface NodeDetail {
  summary: string;
  config: string[];
  access: string[];
}

export interface SimNode {
  id: string;
  /** Centre of the node in diagram units (the diagram is 1600 x 900). */
  x: number;
  y: number;
  w: number;
  h: number;
  kind: NodeKind;
  /** Small label above the name, for example "AWS LAMBDA". */
  service: string;
  title: string;
  sub: string;
  icon: IconName;
  detail: NodeDetail;
}

export interface SimEdge {
  id: string;
  from: string;
  to: string;
  /** Orthogonal polyline from `from` to `to`. */
  points: Point[];
}

export interface Zone {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PacketTone = "data" | "control" | "error";

/** One thing travelling along an edge. `count` > 1 sends a staggered burst (for example several frames). */
export interface Action {
  at: number;
  dur: number;
  edge: string;
  reverse?: boolean;
  label?: string;
  count?: number;
  gap?: number;
  tone?: PacketTone;
}

export type OverlayTone = "info" | "ok" | "warn" | "error";

/** A short caption that pops up next to a node. */
export interface Overlay {
  at: number;
  dur: number;
  node: string;
  text: string;
  tone?: OverlayTone;
}

export type CheckTone = "pass" | "fail" | "info";

export interface Check {
  at: number;
  tone: CheckTone;
  text: string;
}

/** What the "live state" panel shows. The latest entry with the same `id` replaces earlier ones. */
export interface StateEntry {
  at: number;
  store: "status" | "s3" | "ddb";
  id: string;
  text: string;
}

export interface Step {
  id: string;
  title: string;
  narration: string;
  /** Talking points for the presenter. */
  notes: string[];
  /** Nodes in focus during this step. Others are dimmed. */
  focus: string[];
  /** Edges lit during this step. */
  edges: string[];
  /** Milliseconds at 1x speed. */
  duration: number;
  actions: Action[];
  overlays?: Overlay[];
  checks?: Check[];
  checksTitle?: string;
  state?: StateEntry[];
  /** The first step builds the diagram up piece by piece and keeps every node in focus. */
  overview?: boolean;
  /** Repeat forever (used when following a real video). */
  loop?: boolean;
}

export interface Scenario {
  id: string;
  label: string;
  blurb: string;
  /** State that exists before the first step. */
  initial?: StateEntry[];
  steps: Step[];
}
