import * as cheerio from "cheerio";
import { safeFetch, readTextCapped, UnsafeUrlError } from "./ssrf.js";

// The one place the server reads a page the user asked us to audit
// (URL audits, the monitoring re-scan, message match). Callers get
// { markdown, screenshotUrl, provider } and never see which service did it,
// so the provider can be swapped here without touching them.
//
// 1. Firecrawl /v2/scrape (renders JavaScript, takes a screenshot) when
//    FIRECRAWL_API_KEY is set. v1 was shut down on 10 Dec 2026.
// 2. If Firecrawl is not configured or fails, we fetch the HTML ourselves
//    (SSRF-guarded on every redirect hop) and turn it into markdown. No
//    JavaScript runs and there is no screenshot, so pages that only render
//    in the browser are refused rather than audited from an empty shell.
//
// Time budget: Hostinger cuts requests off at 120s and the AI call comes
// after this, so Firecrawl gets FIRECRAWL_TIMEOUT_MS and the direct fetch
// DIRECT_TIMEOUT_MS at most.

export const FIRECRAWL_SCRAPE_URL = "https://api.firecrawl.dev/v2/scrape";
const FIRECRAWL_TIMEOUT_MS = 50_000;
const DIRECT_TIMEOUT_MS = 15_000;
const MAX_HTML_BYTES = 3_000_000;
// Less readable text than this and the page almost certainly needs
// JavaScript (or is a bot wall): auditing it would invent findings.
export const MIN_TEXT_CHARS = 200;

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 GenuineCRO/1.0",
  Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
  "Accept-Language": "en-US,en;q=0.8",
};
const MOBILE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1 GenuineCRO/1.0";

export class PageFetchError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "PageFetchError";
    this.status = status;
  }
}

export async function fetchPage(url, { device = "desktop", screenshot = false, deps = {} } = {}) {
  const firecrawl = deps.firecrawl || scrapeWithFirecrawl;
  const direct = deps.direct || fetchDirect;
  const apiKey = process.env.FIRECRAWL_API_KEY;

  if (apiKey) {
    try {
      return await firecrawl(url, { apiKey, device, screenshot });
    } catch (err) {
      console.warn(`Firecrawl scrape failed for ${url}, fetching directly instead:`, err.message);
    }
  }
  return direct(url, { device });
}

export async function scrapeWithFirecrawl(url, { apiKey, device = "desktop", screenshot = false, timeoutMs = FIRECRAWL_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let res;
  let body;
  try {
    res = await fetch(FIRECRAWL_SCRAPE_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        url,
        formats: screenshot ? ["markdown", { type: "screenshot" }] : ["markdown"],
        onlyMainContent: false,
        waitFor: 2000,
        // v2 serves cached copies up to 2 days old by default; audits and
        // monitoring must see the page as it is now.
        maxAge: 0,
        timeout: timeoutMs - 5_000,
        ...(device === "mobile" ? { mobile: true } : {}),
      }),
      signal: controller.signal,
    });
    body = await res.json().catch(() => ({}));
  } catch (err) {
    throw new PageFetchError(502, err.name === "AbortError" ? "Firecrawl timed out" : `Firecrawl unreachable: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok || body.success === false) {
    throw new PageFetchError(res.ok ? 502 : res.status, body.error || `Scrape failed (${res.status})`);
  }
  const markdown = body.data?.markdown || "";
  if (!markdown.trim()) throw new PageFetchError(422, "No content extracted from URL");
  return { markdown, screenshotUrl: body.data?.screenshot || null, provider: "firecrawl" };
}

export async function fetchDirect(url, { device = "desktop", lookup, timeoutMs = DIRECT_TIMEOUT_MS } = {}) {
  const headers = device === "mobile" ? { ...BROWSER_HEADERS, "User-Agent": MOBILE_UA } : BROWSER_HEADERS;
  // One budget for every redirect hop and the body: safeFetch's own timeout
  // is per hop and stops once headers arrive.
  const deadline = Date.now() + timeoutMs;
  let res;
  try {
    res = await beforeDeadline(safeFetch(url, { headers, timeoutMs, lookup }), deadline);
  } catch (err) {
    if (err instanceof UnsafeUrlError) {
      throw new PageFetchError(400, "That URL can't be scanned. Use a public http(s) address.");
    }
    throw new PageFetchError(502, err.name === "AbortError" ? "The page took too long to respond" : "Could not reach that page");
  }

  if (!res.ok) {
    const blocked = res.status === 401 || res.status === 403 || res.status === 429 || res.status === 503;
    throw new PageFetchError(
      502,
      blocked
        ? `The site refused our request (${res.status}). It may block automated visitors.`
        : `The page returned an error (${res.status})`
    );
  }

  const type = res.headers?.get?.("content-type") || "";
  if (type && !/html|xml|text\/plain/i.test(type)) {
    throw new PageFetchError(422, "That URL isn't a web page");
  }

  let html;
  try {
    html = await readTextCapped(res, MAX_HTML_BYTES, { deadline });
  } catch (err) {
    if (err.name === "AbortError") throw new PageFetchError(502, "The page took too long to respond");
    throw new PageFetchError(422, "The page is too large to scan");
  }

  const markdown = htmlToMarkdown(html, url);
  const textLength = markdown.replace(/!?\[[^\]]*\]\([^)]*\)|[#>*_`\-|]/g, "").replace(/\s+/g, " ").trim().length;
  if (textLength < MIN_TEXT_CHARS) {
    throw new PageFetchError(
      422,
      "We couldn't read enough content from this page. It may only show its content after JavaScript runs, or block automated visitors."
    );
  }
  return { markdown, screenshotUrl: null, provider: "direct" };
}

function beforeDeadline(promise, deadline) {
  let timer;
  const timedOut = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error("Timed out");
      err.name = "AbortError";
      reject(err);
    }, Math.max(0, deadline - Date.now()));
  });
  return Promise.race([promise, timedOut]).finally(() => clearTimeout(timer));
}

// ---------- HTML -> markdown (enough structure for the audit prompts) ----------

const SKIP = new Set(["script", "style", "noscript", "template", "svg", "canvas", "iframe", "object", "embed", "head", "link", "meta"]);
const BLOCK = new Set([
  "p", "div", "section", "article", "main", "header", "footer", "nav", "aside", "form", "fieldset",
  "ul", "ol", "table", "tr", "blockquote", "figure", "figcaption", "details", "summary", "dl", "dt", "dd", "address",
]);

function clean(text) {
  return text.replace(/\s+/g, " ").trim();
}

function absolute(href, base) {
  try {
    return new URL(href, base).toString();
  } catch {
    return href;
  }
}

export function htmlToMarkdown(html, baseUrl) {
  const $ = cheerio.load(html);
  const out = [];
  let line = "";
  const flush = () => {
    const t = line.replace(/[ \t]+/g, " ").trim();
    if (t) out.push(t);
    line = "";
  };
  const inline = (text) => {
    if (text) line += (line && !line.endsWith(" ") ? " " : "") + text;
  };

  const title = clean($("title").first().text());
  const description = clean($('meta[name="description"]').attr("content") || "");
  if (title) out.push(`Title: ${title}`);
  if (description) out.push(`Description: ${description}`);
  if (out.length) out.push("");

  const walk = (node) => {
    if (node.type === "text") {
      inline(clean(node.data || ""));
      return;
    }
    if (node.type !== "tag") return;
    const tag = node.name.toLowerCase();
    if (SKIP.has(tag)) return;
    const el = $(node);
    if (el.attr("hidden") !== undefined || el.attr("aria-hidden") === "true") return;
    if (/display\s*:\s*none|visibility\s*:\s*hidden/i.test(el.attr("style") || "")) return;

    const heading = /^h([1-6])$/.exec(tag);
    if (heading) {
      flush();
      const text = clean(el.text());
      if (text) out.push(`${"#".repeat(Number(heading[1]))} ${text}`);
      return;
    }
    switch (tag) {
      case "br":
        flush();
        return;
      case "hr":
        flush();
        out.push("---");
        return;
      case "img": {
        const alt = clean(el.attr("alt") || "");
        const src = el.attr("src") || el.attr("data-src") || "";
        if (src && !src.startsWith("data:")) inline(`![${alt}](${absolute(src, baseUrl)})`);
        return;
      }
      case "a": {
        const text = clean(el.text()) || clean(el.attr("aria-label") || "") || clean(el.find("img").attr("alt") || "");
        const href = el.attr("href") || "";
        if (!text) return;
        inline(href && !href.startsWith("javascript:") ? `[${text}](${absolute(href, baseUrl)})` : text);
        return;
      }
      case "button": {
        const text = clean(el.text()) || clean(el.attr("aria-label") || "");
        if (text) inline(`[Button: ${text}]`);
        return;
      }
      case "input": {
        const type = (el.attr("type") || "text").toLowerCase();
        if (type === "hidden") return;
        if (type === "submit" || type === "button") {
          const value = clean(el.attr("value") || "");
          if (value) inline(`[Button: ${value}]`);
          return;
        }
        const label = clean(el.attr("placeholder") || el.attr("aria-label") || el.attr("name") || type);
        inline(`[Input (${type}): ${label}]`);
        return;
      }
      case "select":
      case "textarea": {
        const label = clean(el.attr("aria-label") || el.attr("name") || el.attr("placeholder") || tag);
        inline(`[${tag === "select" ? "Select" : "Text area"}: ${label}]`);
        return;
      }
      case "li":
        flush();
        line = "- ";
        node.children.forEach(walk);
        if (line.trim() === "-") line = "";
        flush();
        return;
      case "td":
      case "th":
        node.children.forEach(walk);
        inline("|");
        return;
      default:
        break;
    }

    const block = BLOCK.has(tag);
    if (block) flush();
    node.children.forEach(walk);
    if (block) flush();
  };

  const body = $("body").get(0) || $.root().get(0);
  (body.children || []).forEach(walk);
  flush();

  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
