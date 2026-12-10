import { safeFetch } from "./ssrf.js";
import { saveScreenshot, MAX_SCREENSHOT_BYTES } from "./screenshotStorage.js";

// Firecrawl's screenshot links expire after 24 hours, but the URL ends up in
// saved audits, action items and monitoring history. So as soon as an audit
// has one, we copy the image to our own uploads folder (same place and naming
// as App audit screenshots, which account deletion already cleans up) and
// store that path instead.

const DOWNLOAD_TIMEOUT_MS = 15_000;

function timedOut() {
  const err = new Error("Screenshot download timed out");
  err.name = "AbortError";
  return err;
}

// Fetches an image (SSRF-guarded on every redirect hop) within one time budget
// and size cap, and returns it as a base64 data URL.
export async function downloadImage(url, { lookup, timeoutMs = DOWNLOAD_TIMEOUT_MS } = {}) {
  const deadline = Date.now() + timeoutMs;
  let timer;
  const expired = new Promise((_, reject) => {
    timer = setTimeout(() => reject(timedOut()), timeoutMs);
  });
  let reader;
  try {
    const res = await Promise.race([safeFetch(url, { timeoutMs, lookup }), expired]);
    if (!res.ok) throw new Error(`Screenshot download failed (${res.status})`);
    const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    if (!type.startsWith("image/")) throw new Error("Screenshot link is not an image");
    if (Number(res.headers.get("content-length")) > MAX_SCREENSHOT_BYTES) throw new Error("Screenshot is too large");

    reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), expired]);
      if (done) break;
      received += value.byteLength;
      if (received > MAX_SCREENSHOT_BYTES) throw new Error("Screenshot is too large");
      chunks.push(value);
    }
    reader = null;
    if (Date.now() > deadline) throw timedOut();
    return `data:${type};base64,${Buffer.concat(chunks).toString("base64")}`;
  } finally {
    clearTimeout(timer);
    if (reader) await reader.cancel().catch(() => {});
  }
}

// Returns our own /uploads/app-audits/... path for the screenshot. If it can't
// be copied, it returns the provider's link unchanged: the audit still shows
// the screenshot today, and the app hides it once the link has expired.
export async function storePageScreenshot(remoteUrl, { download = downloadImage, save = saveScreenshot } = {}) {
  if (!remoteUrl) return null;
  try {
    return save(await download(remoteUrl));
  } catch (err) {
    console.warn("Could not store the page screenshot, keeping the provider's link:", err.message);
    return remoteUrl;
  }
}
