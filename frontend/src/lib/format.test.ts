import { describe, expect, it } from "vitest";
import { countReviewItems, describeQuantity, formatBytes, formatRange, formatTime } from "./format";

describe("time formatting", () => {
  it("formats seconds as m:ss", () => {
    expect(formatTime(0)).toBe("0:00");
    expect(formatTime(65.4)).toBe("1:05");
    expect(formatTime(null)).toBe("");
  });
  it("formats ranges and collapses identical ends", () => {
    expect(formatRange(1.95, 6.25)).toBe("0:02–0:06");
    expect(formatRange(5.1, 5.3)).toBe("0:05");
    expect(formatRange(null, null)).toBe("");
    expect(formatRange(3, null)).toBe("0:03");
  });
});

describe("describeQuantity", () => {
  const base = { quantity: null, unit: null, quantity_evidence: null };
  it("shows stated quantities with the quote", () => {
    const q = describeQuantity({ ...base, quantity: "2", unit: "teaspoons", quantity_status: "stated", quantity_evidence: "2 teaspoons of salt" });
    expect(q).toEqual({ text: "2 teaspoons", tone: "ok", note: "Said: “2 teaspoons of salt”" });
  });
  it("marks estimates clearly", () => {
    const q = describeQuantity({ ...base, quantity: "1", unit: "cup", quantity_status: "visual_estimate" });
    expect(q.text).toBe("≈ 1 cup");
    expect(q.tone).toBe("estimate");
  });
  it("never shows a number for missing quantities, even if one slipped through", () => {
    expect(describeQuantity({ ...base, quantity_status: "missing" }).text).toBe("Quantity not stated");
    expect(describeQuantity({ ...base, quantity: "3", quantity_status: "missing" }).text).toBe("Quantity not stated");
  });
});

describe("countReviewItems", () => {
  it("counts flagged ingredients and uncertain steps", () => {
    expect(countReviewItems({ ingredients: [{ needs_review: true }, { needs_review: false }], steps: [{ uncertain: true }, { uncertain: true }] })).toBe(3);
  });
});

describe("formatBytes", () => {
  it("uses sensible units", () => {
    expect(formatBytes(500)).toBe("1 KB");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(5.5 * 1024 * 1024)).toBe("5.5 MB");
    expect(formatBytes(1.5 * 1024 * 1024 * 1024)).toBe("1.50 GB");
  });
});


describe("describeQuantity for estimates", () => {
  const base = { quantity: "30", unit: "g", quantity_evidence: null };
  it("marks video estimates and suggestions as approximate with their reason", () => {
    const v = describeQuantity({ ...base, quantity_status: "visual_estimate", estimate_basis: "a small handful" });
    expect(v).toEqual({ text: "≈ 30 g", tone: "estimate", note: "Estimated from the video, not said: a small handful" });
    const s = describeQuantity({ ...base, quantity_status: "suggested", estimate_basis: "typical for 1 kg carrots" });
    expect(s.tone).toBe("suggested");
    expect(s.text).toBe("≈ 30 g");
    expect(s.note).toBe("Suggested typical amount, not said or shown: typical for 1 kg carrots");
  });
  it("falls back to 'not stated' when an estimate has no amount", () => {
    expect(describeQuantity({ quantity: null, unit: null, quantity_evidence: null, quantity_status: "suggested" }).tone).toBe("missing");
  });
});
