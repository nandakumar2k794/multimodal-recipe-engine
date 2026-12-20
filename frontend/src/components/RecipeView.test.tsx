import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RecipeResponse } from "../api/types";
import ProgressTimeline from "./ProgressTimeline";
import RecipeView from "./RecipeView";

const HINDI = "अब थोड़ा सा घी डाल दो";

const data: RecipeResponse = {
  videoId: "a".repeat(32),
  sourceLanguage: "hi",
  outputLanguage: "en",
  recipe: {
    schema_version: 1,
    title: "Ghee step",
    source_language: "hi",
    output_language: "en",
    ingredients: [
      { name: "ghee", original_text: "घी", quantity: null, unit: null, quantity_status: "missing", quantity_evidence: null, estimate_basis: null, estimate_frame_refs: [], needs_review: true },
      { name: "salt", original_text: "salt", quantity: "2", unit: "teaspoons", quantity_status: "stated", quantity_evidence: "2 teaspoons of salt", estimate_basis: null, estimate_frame_refs: [], needs_review: false },
    ],
    steps: [
      {
        order: 2, instruction: "Stir well.", original_text: null, original_language: null, start_sec: 8, end_sec: 9,
        visual_cue: null, frame_refs: [], alignment: "visual_only", uncertain: false, uncertainty_note: null,
      },
      {
        order: 1, instruction: "Add a little ghee.", original_text: HINDI, original_language: "hi", start_sec: 2, end_sec: 5,
        visual_cue: "Ghee poured into a pan", frame_refs: [3, 99], alignment: "conflict", uncertain: true,
        uncertainty_note: "No visual evidence of ghee being added.",
      },
    ],
    warnings: ["Frames show a test pattern."],
  },
  transcript: { languageCode: "hi-IN", segments: [{ start: 2, end: 5, text: HINDI, confidence: 0.9 }] },
  frames: [{ index: 3, timestamp: 3.5, url: "https://example.test/f3.jpg", observation: null }],
};

const html = renderToStaticMarkup(<RecipeView data={data} sourceLanguageName="Hindi" />);

describe("RecipeView", () => {
  it("shows the title, warnings and source language", () => {
    expect(html).toContain("Ghee step");
    expect(html).toContain("Frames show a test pattern.");
    expect(html).toContain("Spoken in Hindi");
  });

  it("flags missing quantities and shows stated ones with their quote", () => {
    expect(html).toContain("Quantity not stated");
    expect(html).toContain("2 teaspoons");
    expect(html).toContain("Said: “2 teaspoons of salt”");
    const gheeRow = html.split("<li").find((li) => li.includes(">ghee<")) ?? "";
    const visibleText = gheeRow.replace(/^[^>]*>/, "").replace(/<[^>]*>/g, " "); // drop the cut-off <li ...> remainder, then tags
    expect(visibleText).toContain("Quantity not stated");
    expect(visibleText).not.toMatch(/\d/); // no number anywhere in the ghee ingredient's visible text
  });

  it("preserves the original speech next to the English instruction", () => {
    expect(html).toContain(HINDI);
    expect(html).toContain("Said in Hindi");
    expect(html).toContain("Add a little ghee.");
  });

  it("orders steps by step number and shows time ranges", () => {
    expect(html.indexOf("Add a little ghee.")).toBeLessThan(html.indexOf("Stir well."));
    expect(html).toContain("0:02–0:05");
  });

  it("labels alignment and uncertainty", () => {
    expect(html).toContain("Speech and video disagree");
    expect(html).toContain("Seen in video, not said");
    expect(html).toContain("No visual evidence of ghee being added.");
    expect(html).toContain("2 items need review"); // the ghee ingredient and step 1
  });

  it("shows only frames that exist, and keeps the transcript", () => {
    expect(html).toContain("https://example.test/f3.jpg");
    expect(html).not.toContain("f99");
    expect(html).toContain("Original transcript (Hindi)");
  });
});

describe("ProgressTimeline", () => {
  it("marks the active stage", () => {
    const out = renderToStaticMarkup(<ProgressTimeline status="TRANSCRIBING" />);
    expect(out).toContain('aria-current="step"');
    expect(out).toContain("Transcribing speech");
  });
});

describe("winter theme pieces", () => {
  it("renders decorative snow that is hidden from assistive tech", async () => {
    const { default: Snowfall } = await import("./Snowfall");
    const out = renderToStaticMarkup(<Snowfall />);
    expect(out).toContain('aria-hidden="true"');
    expect((out.match(/class="snowflake"/g) ?? []).length).toBeGreaterThan(20);
  });

  it("marks completed stages and the current stage in the progress stepper", () => {
    const out = renderToStaticMarkup(<ProgressTimeline status="TRANSCRIBING" />);
    expect(out).toContain("Listening in the language you chose"); // hint only for the current stage
    expect(out).not.toContain("Spotting ingredients, utensils and actions");
    const done = renderToStaticMarkup(<ProgressTimeline status="COMPLETED" />);
    expect(done).not.toContain("pulse-ring"); // nothing is "in progress" once completed
  });

  it("shows stats and section navigation on the recipe", () => {
    const withDuration = renderToStaticMarkup(<RecipeView data={data} sourceLanguageName="Hindi" durationSec={125} />);
    expect(withDuration).toContain("2:05");
    expect(withDuration).toContain('href="#ingredients"');
    expect(withDuration).toContain('href="#steps"');
    expect(withDuration).toContain('href="#transcript"');
  });
});

describe("estimated quantities", () => {
  const withEstimates: RecipeResponse = {
    ...data,
    recipe: {
      ...data.recipe,
      ingredients: [
        { name: "almonds", original_text: "बादाम", quantity: "30", unit: "g", quantity_status: "visual_estimate", quantity_evidence: null,
          estimate_basis: "a small handful going into the pan", estimate_frame_refs: [3], needs_review: true },
        { name: "cashews", original_text: null, quantity: "20", unit: "g", quantity_status: "suggested", quantity_evidence: null,
          estimate_basis: "typical for 1 kg carrot halwa", estimate_frame_refs: [], needs_review: true },
        { name: "salt", original_text: null, quantity: "2", unit: "teaspoons", quantity_status: "stated", quantity_evidence: "2 teaspoons of salt",
          estimate_basis: null, estimate_frame_refs: [], needs_review: false },
      ],
    },
  };
  const out = renderToStaticMarkup(<RecipeView data={withEstimates} sourceLanguageName="Hindi" />);

  it("labels each kind of amount differently and never shows an estimate as plain", () => {
    expect(out).toContain("≈ 30 g");
    expect(out).toContain("≈ 20 g");
    expect(out).toContain("Estimated from video");
    expect(out).toContain("Suggested amount");
    expect(out).toContain("a small handful going into the pan");
    expect(out).toContain("typical for 1 kg carrot halwa");
    expect(out).toContain("Said: “2 teaspoons of salt”");
    expect(out).not.toMatch(/>30 g</); // the unmarked form must not appear
    expect(out).not.toMatch(/>20 g</);
  });

  it("shows the frame an estimate was based on", () => {
    expect(out).toContain("https://example.test/f3.jpg");
  });
});
