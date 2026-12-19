import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, request } from "./client";
import { validateFile } from "../lib/validateFile";

afterEach(() => vi.unstubAllGlobals());

function stubFetch(status: number, body: string) {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body, { status })));
}

describe("request", () => {
  it("returns parsed JSON on success", async () => {
    stubFetch(200, '{"a":1}');
    await expect(request("/x", undefined, "http://api")).resolves.toEqual({ a: 1 });
  });

  it("maps API error bodies to ApiError", async () => {
    stubFetch(409, '{"error":{"code":"NOT_READY","message":"Recipe is not ready"}}');
    await expect(request("/x", undefined, "http://api")).rejects.toMatchObject({
      code: "NOT_READY",
      message: "Recipe is not ready",
      status: 409,
    });
  });

  it("handles non-JSON error responses", async () => {
    stubFetch(502, "<html>bad gateway</html>");
    await expect(request("/x", undefined, "http://api")).rejects.toMatchObject({ code: "HTTP_ERROR", status: 502 });
  });

  it("reports network failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("failed")));
    const err: unknown = await request("/x", undefined, "http://api").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe("NETWORK_ERROR");
  });
});

describe("validateFile", () => {
  const MB = 1024 * 1024;
  it("accepts supported videos within the limit", () => {
    expect(validateFile({ type: "video/mp4", size: 5 * MB }, 10 * MB, ["video/mp4"])).toBeNull();
  });
  it("rejects wrong type, empty and oversized files", () => {
    expect(validateFile({ type: "image/png", size: 1 }, 10 * MB, ["video/mp4"])).toMatch(/MP4/);
    expect(validateFile({ type: "video/mp4", size: 0 }, 10 * MB, ["video/mp4"])).toMatch(/empty/);
    expect(validateFile({ type: "video/mp4", size: 11 * MB }, 10 * MB, ["video/mp4"])).toMatch(/10 MB/);
  });
});
