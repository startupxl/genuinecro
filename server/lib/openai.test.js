import { describe, it, expect, vi, beforeEach } from "vitest";

const fetchMock = vi.fn();
global.fetch = fetchMock;

process.env.OPENAI_API_KEY = "test-openai-key";

const { callOpenAI, callOpenAIVision, callOpenAIVisionMulti } = await import("./openai.js");

describe("callOpenAI", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("returns the parsed JSON from a successful response", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '{"conversionScore": 70}' } }] }),
    });

    const result = await callOpenAI("some prompt");

    expect(result).toEqual({ conversionScore: 70 });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.openai.com/v1/chat/completions",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer test-openai-key" }),
      })
    );
  });

  it("strips markdown code fences before parsing", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '```json\n{"conversionScore": 55}\n```' } }] }),
    });

    const result = await callOpenAI("some prompt");
    expect(result).toEqual({ conversionScore: 55 });
  });

  it("throws when the response is not ok", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429, text: async () => "rate limited" });
    await expect(callOpenAI("some prompt")).rejects.toThrow();
  });

  it("throws when there is no content in the response", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ choices: [] }) });
    await expect(callOpenAI("some prompt")).rejects.toThrow("No response from AI model");
  });

  it("throws when the content isn't valid JSON", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: "not json at all" } }] }),
    });
    await expect(callOpenAI("some prompt")).rejects.toThrow("Failed to parse AI analysis results");
  });
});

describe("callOpenAIVision", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("sends the prompt and image as a multimodal message and returns the parsed JSON", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '{"conversionScore": 65}' } }] }),
    });

    const result = await callOpenAIVision("describe this screenshot", "data:image/png;base64,abc123");

    expect(result).toEqual({ conversionScore: 65 });
    const [, options] = fetchMock.mock.calls[0];
    const body = JSON.parse(options.body);
    expect(body.messages[1].content).toEqual([
      { type: "text", text: "describe this screenshot" },
      { type: "image_url", image_url: { url: "data:image/png;base64,abc123" } },
    ]);
  });

  it("strips markdown code fences before parsing, same as callOpenAI", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [{ message: { content: '```json\n{"conversionScore": 40}\n```' } }] }),
    });

    const result = await callOpenAIVision("prompt", "data:image/png;base64,abc123");
    expect(result).toEqual({ conversionScore: 40 });
  });

  it("throws when the response is not ok", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 429, text: async () => "rate limited" });
    await expect(callOpenAIVision("prompt", "data:image/png;base64,abc123")).rejects.toThrow();
  });
});

describe("callOpenAIVisionMulti", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ choices: [{ message: { content: '{"journeyScore": 60}' } }] }) });
  });

  it("sends one image part per frame, in order, with the requested detail", async () => {
    const result = await callOpenAIVisionMulti("journey", ["data:image/jpeg;base64,AAA", "data:image/jpeg;base64,BBB"], { detail: "low" });
    expect(result).toEqual({ journeyScore: 60 });
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.messages[1].content).toEqual([
      { type: "text", text: "journey" },
      { type: "image_url", image_url: { url: "data:image/jpeg;base64,AAA", detail: "low" } },
      { type: "image_url", image_url: { url: "data:image/jpeg;base64,BBB", detail: "low" } },
    ]);
  });

  it("passes an abort signal when given a timeout", async () => {
    await callOpenAIVisionMulti("journey", ["data:image/jpeg;base64,AAA"], { timeoutMs: 100_000 });
    expect(fetchMock.mock.calls[0][1].signal).toBeDefined();
  });

  it("reports a timed-out call as a timeout, not a parse failure", async () => {
    fetchMock.mockImplementation((_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    }));
    await expect(callOpenAIVisionMulti("journey", ["data:image/jpeg;base64,AAA"], { timeoutMs: 10 })).rejects.toThrow(/timed out/i);
  });
});

describe("callOpenAIVision with a timeout", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ choices: [{ message: { content: "{}" } }] }) });
  });

  it("passes an abort signal only when a timeout is given", async () => {
    await callOpenAIVision("p", "data:image/png;base64,abc");
    expect(fetchMock.mock.calls[0][1].signal).toBeUndefined();
    await callOpenAIVision("p", "data:image/png;base64,abc", { timeoutMs: 100_000 });
    expect(fetchMock.mock.calls[1][1].signal).toBeDefined();
  });
});

describe("callOpenAI with a timeout", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("passes an abort signal only when a timeout is given", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ choices: [{ message: { content: "{}" } }] }) });
    await callOpenAI("p");
    expect(fetchMock.mock.calls[0][1].signal).toBeUndefined();
    await callOpenAI("p", { timeoutMs: 50_000 });
    expect(fetchMock.mock.calls[1][1].signal).toBeDefined();
  });

  it("reports an aborted call as a timeout", async () => {
    fetchMock.mockImplementation((_url, init) => new Promise((_, reject) => {
      init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    }));
    await expect(callOpenAI("p", { timeoutMs: 10 })).rejects.toThrow("AI analysis timed out");
  });
});
