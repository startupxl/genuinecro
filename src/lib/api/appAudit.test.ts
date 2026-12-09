import { describe, it, expect, vi, beforeEach } from "vitest";
import { analyzeAppScreen, analyzeAppFlow, importFigmaFlow } from "./appAudit";

const input = { imageDataUrl: "data:image/png;base64,abc123", screenLabel: "Dashboard", context: "First-time user" };

describe("analyzeAppScreen", () => {
  beforeEach(() => {
    global.fetch = vi.fn();
  });

  it("posts the screenshot and returns the parsed AnalysisResult", async () => {
    (global.fetch as any).mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        data: { url: "Dashboard", conversionScore: 62, frictionPoints: [] },
      }),
    });

    const result = await analyzeAppScreen(input);

    expect(global.fetch).toHaveBeenCalledWith(
      "/api/app-audit/analyze",
      expect.objectContaining({ method: "POST", body: JSON.stringify(input) })
    );
    expect(result.conversionScore).toBe(62);
  });

  it("throws with the server's error message on failure", async () => {
    (global.fetch as any).mockResolvedValue({
      ok: false,
      json: async () => ({ success: false, error: "A screenshot image is required" }),
    });

    await expect(analyzeAppScreen(input)).rejects.toThrow("A screenshot image is required");
  });
});

describe("analyzeAppFlow", () => {
  beforeEach(() => {
    global.fetch = vi.fn();
  });

  it("posts the ordered steps to the flow endpoint and returns the result", async () => {
    (global.fetch as any).mockResolvedValue({ ok: true, json: async () => ({ success: true, data: { analysisType: "app-flow" } }) });
    const flow = { flowName: "Onboarding", steps: [{ label: "A", imageDataUrl: "data:image/jpeg;base64,a" }, { label: "B", imageDataUrl: "data:image/jpeg;base64,b" }] };
    const result = await analyzeAppFlow(flow);
    expect(result).toEqual({ analysisType: "app-flow" });
    expect(global.fetch).toHaveBeenCalledWith("/api/app-audit/flow", expect.objectContaining({ method: "POST", body: JSON.stringify(flow) }));
  });

  it("throws the server's message on failure", async () => {
    (global.fetch as any).mockResolvedValue({ ok: false, json: async () => ({ success: false, error: "A flow needs 2 to 8 screens" }) });
    await expect(analyzeAppFlow({ flowName: "F", steps: [] })).rejects.toThrow("A flow needs 2 to 8 screens");
  });
});

describe("importFigmaFlow", () => {
  beforeEach(() => {
    global.fetch = vi.fn();
  });

  it("sends the token only in the X-Figma-Token header", async () => {
    const data = { frames: [], orderSource: "canvas", totalFrames: 0 };
    (global.fetch as any).mockResolvedValue({ ok: true, json: async () => ({ success: true, data }) });
    const result = await importFigmaFlow("https://www.figma.com/design/K/A", "figd_secret");
    expect(result).toEqual(data);
    const [url, init] = (global.fetch as any).mock.calls[0];
    expect(url).toBe("/api/app-audit/figma-import");
    expect(url).not.toContain("figd_secret");
    expect(init.body).toBe(JSON.stringify({ url: "https://www.figma.com/design/K/A" }));
    expect(init.headers["X-Figma-Token"]).toBe("figd_secret");
  });

  it("throws the server's message (e.g. Figma's rate limit)", async () => {
    (global.fetch as any).mockResolvedValue({ ok: false, json: async () => ({ success: false, error: "Figma's API limit has been reached" }) });
    await expect(importFigmaFlow("https://www.figma.com/design/K/A", "t")).rejects.toThrow("Figma's API limit has been reached");
  });
});

describe("flow requests that come back as an HTML error page (e.g. the host's 120s cutoff)", () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 504, json: async () => { throw new SyntaxError("Unexpected token '<'"); } });
  });

  it("explains a failed flow audit in plain words", async () => {
    await expect(analyzeAppFlow({ flowName: "F", steps: [] })).rejects.toThrow(/took too long.*fewer screens/i);
  });

  it("explains a failed Figma import in plain words", async () => {
    await expect(importFigmaFlow("https://www.figma.com/design/K/A", "t")).rejects.toThrow(/took too long.*upload the frames/i);
  });
});
