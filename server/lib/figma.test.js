import { describe, it, expect, vi } from "vitest";
import { parseFigmaUrl, orderFlowFrames, fetchFigmaFlow, FigmaError } from "./figma.js";

// --- document builders -------------------------------------------------------
const link = (to) => ({ reactions: [{ actions: [{ type: "NODE", destinationId: to, navigation: "NAVIGATE" }] }] });
const frame = (id, { x = 0, y = 0, links = [], name = `Frame ${id}` } = {}) => ({
  id,
  name,
  type: "FRAME",
  absoluteBoundingBox: { x, y, width: 375, height: 812 },
  children: links.map((to, i) => ({ id: `${id}-btn${i}`, type: "INSTANCE", ...link(to) })),
});
const page = (frames, flowStartingPoints = []) => ({ id: "0:1", type: "CANVAS", name: "Page 1", children: frames, flowStartingPoints });
const doc = (...pages) => ({ document: { id: "0:0", type: "DOCUMENT", children: pages } });

// A tiny but real JPEG header so parseImageDataUrl's magic-byte check passes.
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);

describe("parseFigmaUrl", () => {
  it("reads the file key and node-id from a design link", () => {
    expect(parseFigmaUrl("https://www.figma.com/design/AbC123/My-App?node-id=12-34&t=x")).toEqual({ fileKey: "AbC123", nodeId: "12:34" });
  });

  it("prefers starting-point-node-id on a prototype link", () => {
    expect(parseFigmaUrl("https://www.figma.com/proto/Key9/App?node-id=1-2&starting-point-node-id=5-6")).toEqual({ fileKey: "Key9", nodeId: "5:6" });
  });

  it("accepts legacy /file/ links with no node", () => {
    expect(parseFigmaUrl("https://figma.com/file/K1/Name")).toEqual({ fileKey: "K1", nodeId: null });
  });

  it.each(["https://example.com/design/abc", "not a url", "https://www.figma.com/community/file/123"])("rejects %s", (url) => {
    expect(() => parseFigmaUrl(url)).toThrow(FigmaError);
  });
});

describe("orderFlowFrames", () => {
  it("follows prototype links depth-first from the linked frame and stops at cycles", () => {
    const d = doc(page([
      frame("1:1", { links: ["1:2", "1:4"] }),
      frame("1:2", { links: ["1:3"] }),
      frame("1:3", { links: ["1:1"] }), // cycle back to the start
      frame("1:4"),
      frame("1:5"), // unreachable
    ]));
    const out = orderFlowFrames(d.document, "1:1");
    expect(out.frames.map((f) => f.id)).toEqual(["1:1", "1:2", "1:3", "1:4"]);
    expect(out.orderSource).toBe("prototype");
    expect(out.totalFrames).toBe(5);
  });

  it("starts at the page's first prototype starting point when no node is linked", () => {
    const d = doc(page([frame("1:1"), frame("1:2", { links: ["1:1"] })], [{ nodeId: "1:2", name: "Flow 1" }]));
    expect(orderFlowFrames(d.document, null).frames.map((f) => f.id)).toEqual(["1:2", "1:1"]);
  });

  it("uses the top-level frame when the link points inside a frame", () => {
    const d = doc(page([frame("1:1", { links: ["1:2"] }), frame("1:2")]));
    expect(orderFlowFrames(d.document, "1:1-btn0").frames.map((f) => f.id)).toEqual(["1:1", "1:2"]);
  });

  it("falls back to canvas reading order (rows, then left to right) without prototype links", () => {
    const d = doc(page([
      frame("b", { x: 500, y: 0 }),
      frame("c", { x: 0, y: 1000 }),
      frame("a", { x: 0, y: 0 }),
    ]));
    const out = orderFlowFrames(d.document, null);
    expect(out.frames.map((f) => f.id)).toEqual(["a", "b", "c"]);
    expect(out.orderSource).toBe("canvas");
  });

  it("caps the flow at 8 frames", () => {
    const frames = Array.from({ length: 12 }, (_, i) => frame(`f${i}`, { x: i * 400, links: i < 11 ? [`f${i + 1}`] : [] }));
    const out = orderFlowFrames(doc(page(frames)).document, "f0");
    expect(out.frames).toHaveLength(8);
    expect(out.totalFrames).toBe(12);
  });
});

describe("fetchFigmaFlow", () => {
  const TOKEN = "figd_secret-token-value";
  const okJson = (body) => ({ ok: true, status: 200, headers: new Headers(), json: async () => body });

  function figmaFetch({ fileStatus = 200, retryAfter } = {}) {
    return vi.fn(async (url) => {
      const u = String(url);
      if (u.includes("/v1/files/")) {
        if (fileStatus !== 200) {
          const headers = new Headers(retryAfter ? { "Retry-After": retryAfter } : {});
          return { ok: false, status: fileStatus, headers, json: async () => ({ status: fileStatus, err: "nope" }) };
        }
        return okJson(doc(page([frame("1:1", { links: ["1:2"], name: "Welcome" }), frame("1:2", { name: "Sign up" })])));
      }
      if (u.includes("/v1/images/")) {
        return okJson({ err: null, images: { "1:1": "https://s3.example/a.jpg", "1:2": "https://s3.example/b.jpg" } });
      }
      return { ok: true, status: 200, headers: new Headers({ "content-length": String(JPEG.length) }), arrayBuffer: async () => JPEG };
    });
  }

  it("returns ordered frames as JPEG data URLs using exactly two Figma API calls", async () => {
    const fetchImpl = figmaFetch();
    const out = await fetchFigmaFlow({ url: "https://www.figma.com/design/KEY/App?node-id=1-1", token: TOKEN, fetchImpl });
    expect(out.frames.map((f) => [f.id, f.name])).toEqual([["1:1", "Welcome"], ["1:2", "Sign up"]]);
    expect(out.frames[0].imageDataUrl).toMatch(/^data:image\/jpeg;base64,/);
    const apiCalls = fetchImpl.mock.calls.filter(([u]) => String(u).startsWith("https://api.figma.com/"));
    expect(apiCalls).toHaveLength(2);
    expect(String(apiCalls[1][0])).toContain("ids=1%3A1%2C1%3A2");
    expect(String(apiCalls[1][0])).toContain("format=jpg");
  });

  it("sends the token only in the X-Figma-Token header, never in a URL, and only to Figma's API", async () => {
    const fetchImpl = figmaFetch();
    await fetchFigmaFlow({ url: "https://www.figma.com/design/KEY/App", token: TOKEN, fetchImpl });
    for (const [url, init] of fetchImpl.mock.calls) {
      expect(String(url)).not.toContain(TOKEN);
      const sent = init?.headers?.["X-Figma-Token"];
      if (String(url).startsWith("https://api.figma.com/")) expect(sent).toBe(TOKEN);
      else expect(sent).toBeUndefined();
    }
  });

  it("turns Figma's 429 into a FigmaError telling the user to upload instead, with Retry-After", async () => {
    const fetchImpl = figmaFetch({ fileStatus: 429, retryAfter: "3600" });
    const err = await fetchFigmaFlow({ url: "https://www.figma.com/design/KEY/App", token: TOKEN, fetchImpl }).catch((e) => e);
    expect(err).toBeInstanceOf(FigmaError);
    expect(err.status).toBe(429);
    expect(err.retryAfter).toBe(3600);
    expect(err.message).toMatch(/upload/i);
    expect(err.message).not.toContain(TOKEN);
  });

  it("explains a 403 as a token that can't read the file", async () => {
    const err = await fetchFigmaFlow({ url: "https://www.figma.com/design/KEY/App", token: TOKEN, fetchImpl: figmaFetch({ fileStatus: 403 }) }).catch((e) => e);
    expect(err.status).toBe(403);
    expect(err.message).toMatch(/File content: read/);
  });

  it("reports a missing file as 404", async () => {
    const err = await fetchFigmaFlow({ url: "https://www.figma.com/design/KEY/App", token: TOKEN, fetchImpl: figmaFetch({ fileStatus: 404 }) }).catch((e) => e);
    expect(err.status).toBe(404);
  });
});

describe("fetchFigmaFlow limits", () => {
  const TOKEN = "figd_secret-token-value";

  it("refuses a Figma file too large to load safely, before reading it", async () => {
    const json = vi.fn();
    const fetchImpl = vi.fn(async () => ({ ok: true, status: 200, headers: new Headers({ "content-length": String(80 * 1024 * 1024) }), json }));
    const err = await fetchFigmaFlow({ url: "https://www.figma.com/design/KEY/App", token: TOKEN, fetchImpl }).catch((e) => e);
    expect(err).toBeInstanceOf(FigmaError);
    expect(err.status).toBe(413);
    expect(err.message).toMatch(/upload/i);
    expect(json).not.toHaveBeenCalled();
  });

  // A response whose size isn't announced (chunked/compressed), streamed in 1 MB chunks.
  const unannounced = (megabytes) => {
    const chunk = new Uint8Array(1024 * 1024).fill(32);
    let sent = 0;
    const stream = new ReadableStream({
      pull(controller) {
        if (sent++ < megabytes) controller.enqueue(chunk);
        else controller.close();
      },
    });
    return new Response(stream, { status: 200 });
  };

  it("stops reading a Figma file that turns out too large even without a Content-Length", async () => {
    const fetchImpl = vi.fn(async () => unannounced(60));
    const err = await fetchFigmaFlow({ url: "https://www.figma.com/design/KEY/App", token: TOKEN, fetchImpl }).catch((e) => e);
    expect(err).toBeInstanceOf(FigmaError);
    expect(err.status).toBe(413);
    expect(err.message).toMatch(/upload/i);
  });

  it("stops downloading a rendered frame past 8 MB even without a Content-Length", async () => {
    const fetchImpl = vi.fn(async (url) => {
      const u = String(url);
      if (u.includes("/v1/files/")) return new Response(JSON.stringify(doc(page([frame("1:1", { links: ["1:2"] }), frame("1:2")]))));
      if (u.includes("/v1/images/")) return new Response(JSON.stringify({ err: null, images: { "1:1": "https://s3.example/a.jpg", "1:2": "https://s3.example/b.jpg" } }));
      return unannounced(9);
    });
    const err = await fetchFigmaFlow({ url: "https://www.figma.com/design/KEY/App", token: TOKEN, fetchImpl }).catch((e) => e);
    expect(err).toBeInstanceOf(FigmaError);
    expect(err.status).toBe(413);
  });

  it("gives the whole import one deadline, including reading the response body, and reports it as a timeout", async () => {
    const fetchImpl = vi.fn(async (_url, { signal }) => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      // The body never finishes arriving until the deadline aborts it.
      json: () => new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })))),
    }));
    const err = await fetchFigmaFlow({ url: "https://www.figma.com/design/KEY/App", token: TOKEN, fetchImpl, deadlineMs: 20 }).catch((e) => e);
    expect(err).toBeInstanceOf(FigmaError);
    expect(err.status).toBe(504);
    expect(err.message).toMatch(/upload the frames instead/i);
  });

  it("passes the same abort signal to every request in the import", async () => {
    const JPEG2 = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32)]);
    const fetchImpl = vi.fn(async (url) => {
      const u = String(url);
      if (u.includes("/v1/files/")) return { ok: true, status: 200, headers: new Headers(), json: async () => doc(page([frame("1:1", { links: ["1:2"] }), frame("1:2")])) };
      if (u.includes("/v1/images/")) return { ok: true, status: 200, headers: new Headers(), json: async () => ({ err: null, images: { "1:1": "https://s3.example/a.jpg", "1:2": "https://s3.example/b.jpg" } }) };
      return { ok: true, status: 200, headers: new Headers(), arrayBuffer: async () => JPEG2 };
    });
    await fetchFigmaFlow({ url: "https://www.figma.com/design/KEY/App", token: TOKEN, fetchImpl });
    const signals = new Set(fetchImpl.mock.calls.map(([, init]) => init.signal));
    expect(signals.size).toBe(1);
    expect([...signals][0]).toBeDefined();
  });
});
