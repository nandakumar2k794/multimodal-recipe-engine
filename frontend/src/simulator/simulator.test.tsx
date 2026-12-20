import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { EDGES, NODES, NODE_BY_ID, VIEW_H, VIEW_W } from "./architecture";
import Diagram from "./Diagram";
import { parseDeepLink } from "./deeplink";
import { checksAt, overlaysAt, packetsAt, pointAt, polylineLength, stateAt, stepEnd, validateScenario } from "./engine";
import { LIVE_STATUSES, liveScenario, liveStep } from "./live";
import { ChecksPanel, Drawer, StatePanel } from "./panels";
import { SCENARIOS } from "./scenarios";
import SimulatorPage from "./SimulatorPage";
import type { Point, Scenario, SimNode, Step } from "./types";

function step(partial: Partial<Step>): Step {
  return {
    id: "s", title: "t", narration: "n", notes: [], focus: [], edges: [], duration: 5000, actions: [], ...partial,
  };
}

// ---- geometry -----------------------------------------------------------------------------------
describe("polyline geometry", () => {
  const pts: Point[] = [[0, 0], [100, 0], [100, 50]];
  it("measures and walks along corners", () => {
    expect(polylineLength(pts)).toBe(150);
    expect(pointAt(pts, 0)).toEqual([0, 0]);
    expect(pointAt(pts, 50)).toEqual([50, 0]);
    expect(pointAt(pts, 125)).toEqual([100, 25]);
    expect(pointAt(pts, 9999)).toEqual([100, 50]);
    expect(pointAt(pts, -5)).toEqual([0, 0]);
  });
});

// ---- the architecture itself --------------------------------------------------------------------------
function onBoundary(p: Point, n: SimNode): boolean {
  const l = n.x - n.w / 2, r = n.x + n.w / 2, t = n.y - n.h / 2, b = n.y + n.h / 2;
  const [x, y] = p;
  const onVertical = (Math.abs(x - l) < 0.5 || Math.abs(x - r) < 0.5) && y >= t - 0.5 && y <= b + 0.5;
  const onHorizontal = (Math.abs(y - t) < 0.5 || Math.abs(y - b) < 0.5) && x >= l - 0.5 && x <= r + 0.5;
  return onVertical || onHorizontal;
}

describe("architecture layout", () => {
  it("has unique ids and every edge joins two real nodes", () => {
    expect(new Set(NODES.map((n) => n.id)).size).toBe(NODES.length);
    expect(new Set(EDGES.map((e) => e.id)).size).toBe(EDGES.length);
    for (const e of EDGES) {
      expect(NODE_BY_ID[e.from], `${e.id} from`).toBeDefined();
      expect(NODE_BY_ID[e.to], `${e.id} to`).toBeDefined();
    }
  });

  it("starts and ends every connector on the border of the right service", () => {
    for (const e of EDGES) {
      expect(onBoundary(e.points[0], NODE_BY_ID[e.from]), `${e.id} start`).toBe(true);
      expect(onBoundary(e.points[e.points.length - 1], NODE_BY_ID[e.to]), `${e.id} end`).toBe(true);
    }
  });

  it("uses only horizontal and vertical lines", () => {
    for (const e of EDGES) {
      for (let i = 1; i < e.points.length; i++) {
        const [x0, y0] = e.points[i - 1];
        const [x1, y1] = e.points[i];
        expect(x0 === x1 || y0 === y1, `${e.id} segment ${i}`).toBe(true);
      }
    }
  });

  it("keeps every node and connector inside the canvas and nodes apart", () => {
    for (const n of NODES) {
      expect(n.x - n.w / 2).toBeGreaterThanOrEqual(0);
      expect(n.x + n.w / 2).toBeLessThanOrEqual(VIEW_W);
      expect(n.y - n.h / 2).toBeGreaterThanOrEqual(0);
      expect(n.y + n.h / 2).toBeLessThanOrEqual(VIEW_H);
    }
    for (const e of EDGES) for (const [x, y] of e.points) {
      expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(VIEW_W);
      expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(VIEW_H);
    }
    for (const a of NODES) for (const b of NODES) {
      if (a.id >= b.id) continue;
      const overlap = Math.abs(a.x - b.x) < (a.w + b.w) / 2 + 8 && Math.abs(a.y - b.y) < (a.h + b.h) / 2 + 8;
      expect(overlap, `${a.id} and ${b.id} overlap`).toBe(false);
    }
  });

  it("describes every service with details a presenter can use", () => {
    for (const n of NODES) {
      expect(n.detail.summary.length, n.id).toBeGreaterThan(20);
      expect(n.detail.config.length, n.id).toBeGreaterThan(0);
      expect(n.detail.access.length, n.id).toBeGreaterThan(0);
    }
  });
});

// ---- timeline ----------------------------------------------------------------------------------------
describe("packetsAt", () => {
  const s = step({
    edges: ["browser_apigw", "apigw_api"],
    actions: [
      { at: 1000, dur: 1000, edge: "browser_apigw", label: "forward" },
      { at: 1000, dur: 1000, edge: "apigw_api", reverse: true, label: "backward" },
      { at: 3000, dur: 1000, edge: "browser_apigw", count: 3, gap: 100, label: "burst" },
    ],
  });

  it("shows nothing outside an action's window", () => {
    expect(packetsAt(s, 0)).toEqual([]);
    expect(packetsAt(s, 1000)).toEqual([]);
    expect(packetsAt(s, 2500)).toEqual([]);
    expect(packetsAt(s, 9000)).toEqual([]);
  });

  it("moves along the edge in the requested direction", () => {
    const mid = packetsAt(s, 1500);
    const fwd = mid.find((p) => p.label === "forward")!;
    const back = mid.find((p) => p.label === "backward")!;
    expect(fwd.x).toBeCloseTo(255, 0); // halfway from 215 to 295
    expect(back.x).toBeCloseTo(520, 0); // halfway from 555 back to 485
    const early = packetsAt(s, 1150);
    expect(early.find((p) => p.label === "forward")!.x).toBeLessThan(fwd.x);
    expect(early.find((p) => p.label === "backward")!.x).toBeGreaterThan(back.x);
  });

  it("sends a staggered burst and labels only the first packet", () => {
    const burst = packetsAt(s, 3250).filter((p) => p.edge === "browser_apigw");
    expect(burst).toHaveLength(3);
    expect(burst.filter((p) => p.label).map((p) => p.label)).toEqual(["burst"]);
    expect(new Set(burst.map((p) => p.key)).size).toBe(3);
  });
});

describe("overlays, checks and state", () => {
  const s = step({
    overlays: [{ at: 100, dur: 500, node: "api", text: "hello" }],
    checks: [{ at: 200, tone: "pass", text: "one" }, { at: 800, tone: "fail", text: "two" }],
  });
  it("shows captions only while they are due", () => {
    expect(overlaysAt(s, 50)).toHaveLength(0);
    expect(overlaysAt(s, 300)).toHaveLength(1);
    expect(overlaysAt(s, 600)).toHaveLength(0);
  });
  it("reveals checks one by one and keeps them", () => {
    expect(checksAt(s, 100)).toHaveLength(0);
    expect(checksAt(s, 300).map((c) => c.text)).toEqual(["one"]);
    expect(checksAt(s, 5000).map((c) => c.text)).toEqual(["one", "two"]);
  });

  const scenario: Scenario = {
    id: "x", label: "x", blurb: "x",
    initial: [{ at: 0, store: "s3", id: "video", text: "uploads/video" }],
    steps: [
      step({ id: "a", state: [{ at: 500, store: "status", id: "status", text: "QUEUED" }, { at: 500, store: "ddb", id: "META", text: "META queued" }] }),
      step({ id: "b", state: [{ at: 1000, store: "status", id: "status", text: "DONE" }, { at: 1000, store: "ddb", id: "META", text: "META done" }, { at: 200, store: "s3", id: "out", text: "out.json" }] }),
    ],
  };
  it("accumulates stored data across steps and lets later updates replace earlier ones", () => {
    expect(stateAt(scenario, 0, 0).status).toBeNull();
    expect(stateAt(scenario, 0, 600).status).toBe("QUEUED");
    const during = stateAt(scenario, 1, 100);
    expect(during.status).toBe("QUEUED"); // the new step has not produced anything yet
    expect(during.s3.map((e) => e.text)).toEqual(["uploads/video"]);
    const late = stateAt(scenario, 1, 1500);
    expect(late.status).toBe("DONE");
    expect(late.ddb.map((e) => e.text)).toEqual(["META done"]); // replaced, not duplicated
    expect(late.s3.map((e) => e.text)).toEqual(["uploads/video", "out.json"]);
  });
});

// ---- the scenarios -------------------------------------------------------------------------------------
describe("scenarios", () => {
  it("ships the walkthroughs a presenter needs", () => {
    expect(SCENARIOS.map((s) => s.id)).toEqual(["journey", "failure", "trust"]);
    expect(SCENARIOS[0].steps.length).toBeGreaterThanOrEqual(10);
  });

  it.each(SCENARIOS.map((s) => [s.id, s] as const))("%s only uses real nodes and edges and fits its timing", (_id, scenario) => {
    expect(validateScenario(scenario)).toEqual([]);
  });

  it("starts the journey with the whole system, then follows the real pipeline order", () => {
    const [first, ...rest] = SCENARIOS[0].steps;
    expect(first.overview).toBe(true);
    expect(first.focus.length).toBe(NODES.length);
    const order = rest.map((s) => s.id);
    expect(order).toEqual(["open", "create", "upload", "start", "preprocess", "transcribe", "vision", "recipe", "show"]);
  });

  it("explains every step for the presenter", () => {
    for (const sc of SCENARIOS) for (const st of sc.steps) {
      expect(st.notes.length, `${sc.id}/${st.id} notes`).toBeGreaterThan(0);
      expect(st.narration.length).toBeGreaterThan(40);
    }
  });

  it("detects a broken scenario", () => {
    const bad = step({ focus: ["nope"], edges: ["browser_apigw"], duration: 100, actions: [{ at: 0, dur: 500, edge: "api_ddb" }] });
    const problems = validateScenario({ id: "bad", label: "", blurb: "", steps: [bad] });
    expect(problems.some((p) => p.includes("unknown focus node"))).toBe(true);
    expect(problems.some((p) => p.includes("not lit"))).toBe(true);
    expect(problems.some((p) => p.includes("after the 100 ms step"))).toBe(true);
    expect(stepEnd(bad)).toBe(500);
  });
});

// ---- live mode ---------------------------------------------------------------------------------------
describe("live mode", () => {
  it("has a valid looping step for every pipeline status", () => {
    expect(LIVE_STATUSES).toEqual(
      expect.arrayContaining(["UPLOADING", "QUEUED", "PREPROCESSING", "TRANSCRIBING", "ANALYZING_FRAMES", "GENERATING_RECIPE", "COMPLETED", "FAILED"]),
    );
    for (const status of LIVE_STATUSES) {
      const sc = liveScenario(status);
      expect(validateScenario(sc), status).toEqual([]);
      expect(sc.steps[0].loop).toBe(true);
      expect(sc.steps[0].focus.length).toBeGreaterThan(0);
    }
  });

  it("lights the right services for the stage", () => {
    expect(liveStep("TRANSCRIBING").focus).toEqual(expect.arrayContaining(["tr", "trsvc"]));
    expect(liveStep("ANALYZING_FRAMES").focus).toEqual(expect.arrayContaining(["vis", "bed"]));
    expect(liveStep("FAILED").focus).toContain("fail");
  });

  it("waits quietly when there is no video or the status is unknown", () => {
    expect(liveStep(null).focus).toEqual([]);
    expect(liveStep("SOMETHING_NEW").id).toBe("live-waiting");
    expect(validateScenario(liveScenario(null))).toEqual([]);
  });
});

// ---- rendering -----------------------------------------------------------------------------------------
describe("Diagram", () => {
  const journey = SCENARIOS[0];
  const render = (st: Step, t: number, selected: string | null = null) =>
    renderToStaticMarkup(<Diagram step={st} t={t} selected={selected} onSelect={() => undefined} />);

  it("draws every service with its name", () => {
    const html = render(journey.steps[0], 0);
    for (const n of NODES) {
      expect(html).toContain(n.service);
      expect(html).toContain(`>${n.title}<`);
    }
  });

  it("builds up in the overview and dims the services that are not in focus afterwards", () => {
    expect(render(journey.steps[0], 0)).toContain("sim-build");
    const upload = journey.steps.find((s) => s.id === "upload")!;
    const html = render(upload, 0);
    expect(html).not.toContain("sim-build");
    expect((html.match(/sim-node active/g) ?? []).length).toBe(2); // browser and S3
    expect(html).toContain("sim-node dim");
  });

  it("shows moving packets with their labels and captions on time", () => {
    const upload = journey.steps.find((s) => s.id === "upload")!;
    expect(render(upload, 100)).not.toContain("video file");
    expect(render(upload, 2000)).toContain("video file");
    expect(render(upload, 5000)).toContain("stored, expires in 7 days");
  });

  it("marks the selected service", () => {
    const html = render(journey.steps[0], 0, "s3");
    expect((html.match(/sim-node selected/g) ?? []).length).toBe(1); // only the chosen service
    expect(html).not.toContain("sim-node  "); // no stray spaces in class names
  });
});

describe("panels", () => {
  it("shows what is stored, newest changes included", () => {
    const html = renderToStaticMarkup(
      <StatePanel state={{ status: "COMPLETED", s3: [{ at: 0, store: "s3", id: "a", text: "uploads/{id}/video.mp4" }], ddb: [{ at: 0, store: "ddb", id: "META", text: "META Â· COMPLETED" }] }} />,
    );
    expect(html).toContain("COMPLETED");
    expect(html).toContain("uploads/{id}/video.mp4");
    expect(html).toContain("META Â· COMPLETED");
    expect(renderToStaticMarkup(<StatePanel state={{ status: null, s3: [], ddb: [] }} />)).toContain("Nothing stored yet");
  });

  it("lists checks with a pass or fail marker", () => {
    const html = renderToStaticMarkup(
      <ChecksPanel title="Guardrails" checks={[{ at: 0, tone: "pass", text: "Said amounts verified" }, { at: 0, tone: "fail", text: "Price rejected" }]} />,
    );
    expect(html).toContain("Guardrails");
    expect(html).toContain("Said amounts verified");
    expect(html).toContain("Price rejected");
  });

  it("shows talking points, or the details of the selected service", () => {
    const notes = renderToStaticMarkup(<Drawer notes={["Say this first"]} node={null} tab="notes" onTab={() => undefined} onClose={() => undefined} />);
    expect(notes).toContain("Say this first");
    const svc = renderToStaticMarkup(<Drawer notes={[]} node={NODE_BY_ID.s3} tab="service" onTab={() => undefined} onClose={() => undefined} />);
    expect(svc).toContain("Media bucket");
    expect(svc).toContain("Every object expires after 7 days");
    expect(svc).toContain("Configuration");
  });
});

describe("SimulatorPage", () => {
  it("opens on the first step with scenario tabs, controls and the live option", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <SimulatorPage />
      </MemoryRouter>,
    );
    expect(html).toContain("Architecture simulator");
    expect(html).toContain("The whole system");
    for (const s of SCENARIOS) expect(html).toContain(s.label);
    expect(html).toContain("Live");
    expect(html).toContain('aria-label="Next step"');
    expect(html).toContain("step 1 of 10");
    expect(html).toContain("Back to app");
  });
});

describe("deep links", () => {
  it("uses sensible defaults", () => {
    expect(parseDeepLink("")).toEqual({ tab: "journey", start: undefined, node: null, notes: false, video: null });
  });

  it("opens a given scenario, step and moment", () => {
    const d = parseDeepLink("?scenario=failure&step=3&t=1500&paused=1&node=ddb&notes=1");
    expect(d.tab).toBe("failure");
    expect(d.start).toEqual({ step: 2, t: 1500, paused: true });
    expect(d.node).toBe("ddb");
    expect(d.notes).toBe(true);
    expect(parseDeepLink("?scenario=live").tab).toBe("live");
  });

  it("never breaks on a bad link", () => {
    expect(parseDeepLink("?scenario=nope&node=nope").tab).toBe("journey");
    expect(parseDeepLink("?scenario=nope&node=nope").node).toBeNull();
    expect(parseDeepLink("?step=999").start?.step).toBe(SCENARIOS[0].steps.length - 1); // clamped to the last step
    expect(parseDeepLink("?step=-4&t=abc").start).toEqual({ step: 0, t: 0, paused: false });
    expect(parseDeepLink("?scenario=live&step=5").start?.step).toBe(0); // live has a single step
    expect(parseDeepLink("?scenario=toString").tab).toBe("journey"); // not fooled by inherited object keys
  });
});



describe("deep links to a video", () => {
  const id = "2342bd2f8482465d86e8109e63392465";
  it("opens live mode on that video", () => {
    const d = parseDeepLink(`?video=${id}`);
    expect(d.tab).toBe("live");
    expect(d.video).toBe(id);
  });
  it("lets an explicit scenario win, and ignores IDs that are not 32 hex characters", () => {
    expect(parseDeepLink(`?scenario=trust&video=${id}`).tab).toBe("trust");
    expect(parseDeepLink("?video=abc").video).toBeNull();
    expect(parseDeepLink("?video=abc").tab).toBe("journey");
    expect(parseDeepLink("?video=../../etc/passwd").video).toBeNull();
  });
});
