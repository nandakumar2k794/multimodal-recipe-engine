import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Frame, Step } from "../api/types";
import TimelineStrip, { placeSteps, tickInterval } from "./TimelineStrip";

function step(order: number, start: number | null, end: number | null, extra: Partial<Step> = {}): Step {
  return {
    order, instruction: `Step ${order} text`, original_text: null, original_language: null, start_sec: start, end_sec: end,
    visual_cue: null, frame_refs: [], alignment: "speech_only", uncertain: false, uncertainty_note: null, ...extra,
  };
}

describe("placeSteps", () => {
  it("puts non-overlapping steps in one lane and overlapping steps in separate lanes", () => {
    const placed = placeSteps([step(1, 0, 10), step(2, 12, 20), step(3, 15, 30), step(4, 31, 40)]);
    expect(placed.map((p) => [p.step.order, p.lane])).toEqual([[1, 0], [2, 0], [3, 1], [4, 0]]);
  });

  it("skips steps that have no times instead of guessing", () => {
    expect(placeSteps([step(1, null, 5), step(2, 3, null), step(3, 1, 2)]).map((p) => p.step.order)).toEqual([3]);
  });

  it("treats an end before the start as a zero-length step", () => {
    const [p] = placeSteps([step(1, 10, 4)]);
    expect(p.end).toBe(10);
  });
});

describe("tickInterval", () => {
  it("scales the ruler with the video length", () => {
    expect(tickInterval(90)).toBe(15);
    expect(tickInterval(300)).toBe(30);
    expect(tickInterval(565)).toBe(60);
  });
});

describe("TimelineStrip", () => {
  const frames: Frame[] = [
    { index: 0, timestamp: 10, url: "https://example.test/a.jpg", observation: null },
    { index: 1, timestamp: 50, url: "https://example.test/b.jpg", observation: null },
    { index: 2, timestamp: 90, observation: null }, // no image available: must not render
  ];
  const html = renderToStaticMarkup(
    <TimelineStrip frames={frames} steps={[step(1, 5, 25), step(2, 40, 70, { uncertain: true }), step(3, null, null)]} durationSec={100} />,
  );

  it("shows frames that have images, at their place on the clock", () => {
    expect(html).toContain("https://example.test/a.jpg");
    expect(html).toContain("https://example.test/b.jpg");
    expect(html).not.toContain("c.jpg");
    expect(html).toContain("left:10%"); // 10 s of 100 s
    expect(html).toContain("left:50%");
  });

  it("links timed steps to their cards and leaves out untimed ones", () => {
    expect(html).toContain('href="#step-1"');
    expect(html).toContain('href="#step-2"');
    expect(html).not.toContain('href="#step-3"');
    expect(html).toContain("left:5%");
    expect(html).toContain("width:max(20%"); // 5 s to 25 s of 100 s
  });

  it("marks uncertain steps and draws a ruler", () => {
    expect(html).toMatch(/class="[^"]*hatch[^"]*"[^>]*title="Step 2 text"|title="Step 2 text"[^>]*class="[^"]*hatch/);
    expect(html).toContain("0:15"); // first tick after 0:00 for a short video
  });
});
