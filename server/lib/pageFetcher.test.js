import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchPage,
  scrapeWithFirecrawl,
  fetchDirect,
  htmlToMarkdown,
  PageFetchError,
  FIRECRAWL_SCRAPE_URL,
} from "./pageFetcher.js";

const fetchMock = vi.fn();
global.fetch = fetchMock;
const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];
const privateLookup = async () => [{ address: "10.0.0.5", family: 4 }];

const LONG_COPY = "Our widgets help small teams ship faster and spend less time on busywork every single week. ".repeat(4);
const PAGE = `<!doctype html><html><head><title>Widgets Inc</title>
<meta name="description" content="The best widgets">
<script>window.secret = "do not include";</script><style>body{color:red}</style></head>
<body>
  <nav><a href="/pricing">Pricing</a> <a href="javascript:void(0)">Menu</a></nav>
  <h1>Ship faster with Widgets</h1>
  <p>${LONG_COPY}</p>
  <ul><li>Fast setup</li><li>No credit card</li></ul>
  <img src="/hero.png" alt="Hero shot"><img src="data:image/png;base64,AAAA" alt="inline">
  <form><input type="email" placeholder="Work email"><input type="hidden" name="csrf" value="x">
  <button>Start free trial</button></form>
  <div hidden>Hidden promo</div><div style="display:none">Also hidden</div>
</body></html>`;

function htmlResponse(html, { status = 200, type = "text/html; charset=utf-8" } = {}) {
  return { ok: status >= 200 && status < 300, status, headers: new Headers({ "content-type": type }), text: async () => html };
}

describe("htmlToMarkdown", () => {
  const md = htmlToMarkdown(PAGE, "https://widgets.example/home");

  it("keeps title, description, headings, copy, lists, links, images, buttons and inputs", () => {
    expect(md).toContain("Title: Widgets Inc");
    expect(md).toContain("Description: The best widgets");
    expect(md).toContain("# Ship faster with Widgets");
    expect(md).toContain("Our widgets help small teams");
    expect(md).toContain("- Fast setup");
    expect(md).toContain("- No credit card");
    expect(md).toContain("[Pricing](https://widgets.example/pricing)");
    expect(md).toContain("![Hero shot](https://widgets.example/hero.png)");
    expect(md).toContain("[Button: Start free trial]");
    expect(md).toContain("[Input (email): Work email]");
  });

  it("drops scripts, styles, hidden elements, hidden inputs, data: images and javascript: links", () => {
    expect(md).not.toContain("do not include");
    expect(md).not.toContain("color:red");
    expect(md).not.toContain("Hidden promo");
    expect(md).not.toContain("Also hidden");
    expect(md).not.toContain("csrf");
    expect(md).not.toContain("data:image");
    expect(md).not.toContain("javascript:");
    expect(md).toContain("Menu");
  });
});

describe("scrapeWithFirecrawl", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("calls /v2/scrape fresh (maxAge 0) with a screenshot and mobile when asked", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ success: true, data: { markdown: "# Hi", screenshot: "https://shot.example/a.png" } }),
    });

    const page = await scrapeWithFirecrawl("https://widgets.example", { apiKey: "k", device: "mobile", screenshot: true });

    expect(page).toEqual({ markdown: "# Hi", screenshotUrl: "https://shot.example/a.png", provider: "firecrawl" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(FIRECRAWL_SCRAPE_URL);
    expect(url).toContain("/v2/scrape");
    expect(init.headers.Authorization).toBe("Bearer k");
    const body = JSON.parse(init.body);
    expect(body).toMatchObject({
      url: "https://widgets.example",
      formats: ["markdown", { type: "screenshot" }],
      onlyMainContent: false,
      maxAge: 0,
      mobile: true,
    });
  });

  it("asks for markdown only, desktop, when no screenshot is wanted", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true, data: { markdown: "# Hi" } }) });

    const page = await scrapeWithFirecrawl("https://widgets.example", { apiKey: "k" });

    expect(page.screenshotUrl).toBeNull();
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.formats).toEqual(["markdown"]);
    expect(body).not.toHaveProperty("mobile");
  });

  it("throws Firecrawl's status and message on an error response", async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 402, json: async () => ({ success: false, error: "Insufficient credits" }) });

    await expect(scrapeWithFirecrawl("https://widgets.example", { apiKey: "k" })).rejects.toMatchObject({
      name: "PageFetchError",
      status: 402,
      message: "Insufficient credits",
    });
  });

  it("throws when Firecrawl returns no markdown", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ success: true, data: { markdown: "  " } }) });

    await expect(scrapeWithFirecrawl("https://widgets.example", { apiKey: "k" })).rejects.toMatchObject({ status: 422 });
  });

  it("gives up after its timeout", async () => {
    fetchMock.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    }));

    await expect(scrapeWithFirecrawl("https://widgets.example", { apiKey: "k", timeoutMs: 20 })).rejects.toMatchObject({
      status: 502,
      message: "Firecrawl timed out",
    });
  });
});

describe("fetchDirect", () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it("returns markdown and no screenshot for a normal HTML page", async () => {
    fetchMock.mockResolvedValue(htmlResponse(PAGE));

    const page = await fetchDirect("https://widgets.example", { lookup: publicLookup });

    expect(page.provider).toBe("direct");
    expect(page.screenshotUrl).toBeNull();
    expect(page.markdown).toContain("# Ship faster with Widgets");
    expect(fetchMock.mock.calls[0][1].redirect).toBe("manual");
  });

  it("sends a mobile user agent for mobile audits", async () => {
    fetchMock.mockResolvedValue(htmlResponse(PAGE));

    await fetchDirect("https://widgets.example", { device: "mobile", lookup: publicLookup });

    expect(fetchMock.mock.calls[0][1].headers["User-Agent"]).toMatch(/iPhone/);
  });

  it("refuses hosts that resolve to private addresses without fetching", async () => {
    await expect(fetchDirect("https://sneaky.example", { lookup: privateLookup })).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a redirect to an internal address", async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 302,
      headers: new Headers({ location: "http://169.254.169.254/latest/meta-data" }),
    });

    await expect(fetchDirect("https://widgets.example", { lookup: publicLookup })).rejects.toMatchObject({ status: 400 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("explains a bot block", async () => {
    fetchMock.mockResolvedValue(htmlResponse("Access denied", { status: 403 }));

    await expect(fetchDirect("https://widgets.example", { lookup: publicLookup })).rejects.toMatchObject({
      status: 502,
      message: expect.stringContaining("refused our request (403)"),
    });
  });

  it("refuses non-HTML responses", async () => {
    fetchMock.mockResolvedValue(htmlResponse("%PDF-1.7", { type: "application/pdf" }));

    await expect(fetchDirect("https://widgets.example/a.pdf", { lookup: publicLookup })).rejects.toMatchObject({ status: 422 });
  });

  it("gives up on a page that keeps sending its body too slowly", async () => {
    let cancelled = false;
    const body = {
      getReader: () => ({
        read: () => new Promise(() => {}),
        cancel: async () => {
          cancelled = true;
        },
      }),
    };
    fetchMock.mockResolvedValue({ ok: true, status: 200, headers: new Headers({ "content-type": "text/html" }), body });

    await expect(fetchDirect("https://slow.example", { lookup: publicLookup, timeoutMs: 50 })).rejects.toMatchObject({
      status: 502,
      message: "The page took too long to respond",
    });
    expect(cancelled).toBe(true);
  });

  it("gives up when the response headers never arrive", async () => {
    fetchMock.mockImplementation(() => new Promise(() => {}));

    await expect(fetchDirect("https://slow.example", { lookup: publicLookup, timeoutMs: 50 })).rejects.toMatchObject({
      status: 502,
      message: "The page took too long to respond",
    });
  });

  it("refuses a JavaScript-only shell instead of auditing an empty page", async () => {
    fetchMock.mockResolvedValue(
      htmlResponse('<html><head><title>App</title></head><body><div id="root"></div><script src="/app.js"></script></body></html>')
    );

    await expect(fetchDirect("https://spa.example", { lookup: publicLookup })).rejects.toMatchObject({
      status: 422,
      message: expect.stringContaining("JavaScript"),
    });
  });
});

describe("fetchPage", () => {
  const firecrawlPage = { markdown: "# From Firecrawl", screenshotUrl: "https://shot.example/a.png", provider: "firecrawl" };
  const directPage = { markdown: "# Direct", screenshotUrl: null, provider: "direct" };
  let saved;

  beforeEach(() => {
    saved = process.env.FIRECRAWL_API_KEY;
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.FIRECRAWL_API_KEY;
    else process.env.FIRECRAWL_API_KEY = saved;
    vi.restoreAllMocks();
  });

  it("uses Firecrawl when it is configured and works", async () => {
    process.env.FIRECRAWL_API_KEY = "k";
    const firecrawl = vi.fn().mockResolvedValue(firecrawlPage);
    const direct = vi.fn();

    const page = await fetchPage("https://widgets.example", { device: "mobile", screenshot: true, deps: { firecrawl, direct } });

    expect(page).toBe(firecrawlPage);
    expect(firecrawl).toHaveBeenCalledWith("https://widgets.example", { apiKey: "k", device: "mobile", screenshot: true });
    expect(direct).not.toHaveBeenCalled();
  });

  it("falls back to a direct fetch when Firecrawl fails", async () => {
    process.env.FIRECRAWL_API_KEY = "k";
    const firecrawl = vi.fn().mockRejectedValue(new PageFetchError(402, "Insufficient credits"));
    const direct = vi.fn().mockResolvedValue(directPage);

    const page = await fetchPage("https://widgets.example", { device: "mobile", deps: { firecrawl, direct } });

    expect(page).toBe(directPage);
    expect(direct).toHaveBeenCalledWith("https://widgets.example", { device: "mobile" });
  });

  it("fetches directly when Firecrawl isn't configured", async () => {
    delete process.env.FIRECRAWL_API_KEY;
    const firecrawl = vi.fn();
    const direct = vi.fn().mockResolvedValue(directPage);

    expect(await fetchPage("https://widgets.example", { deps: { firecrawl, direct } })).toBe(directPage);
    expect(firecrawl).not.toHaveBeenCalled();
  });

  it("reports the direct fetch's error when both fail", async () => {
    process.env.FIRECRAWL_API_KEY = "k";
    const firecrawl = vi.fn().mockRejectedValue(new PageFetchError(500, "Firecrawl down"));
    const direct = vi.fn().mockRejectedValue(new PageFetchError(422, "Needs JavaScript"));

    await expect(fetchPage("https://widgets.example", { deps: { firecrawl, direct } })).rejects.toMatchObject({
      status: 422,
      message: "Needs JavaScript",
    });
  });
});
