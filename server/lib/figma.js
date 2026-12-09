import { parseImageDataUrl, MAX_SCREENSHOT_BYTES, InvalidImageError } from "./screenshotStorage.js";

// Reads a flow of screens out of a Figma file for the App audit "Flow" mode.
//
// The user's personal access token is passed in per call and used only in the
// X-Figma-Token header to api.figma.com. It is never stored, logged, put in a
// URL, or included in an error message.
//
// GET /v1/files and GET /v1/images are Figma's strictest rate-limit tier (a few
// calls a MONTH for View/Collab seats), so an import makes exactly two API
// calls: one for the document, one to render the chosen frames.

const FIGMA_API = "https://api.figma.com/v1";
export const MAX_FLOW_FRAMES = 8;
// One deadline for the whole import (file + render + downloads), so it ends
// with a clear message inside Hostinger's 120s request cutoff.
export const IMPORT_DEADLINE_MS = 100_000;
// Big design-system files can be hundreds of MB of JSON; don't load those.
export const MAX_FILE_JSON_BYTES = 50 * 1024 * 1024;

export class FigmaError extends Error {
  constructor(status, message, { retryAfter } = {}) {
    super(message);
    this.name = "FigmaError";
    this.status = status;
    if (retryAfter !== undefined) this.retryAfter = retryAfter;
  }
}

const NOT_A_FIGMA_LINK = "That doesn't look like a Figma design or prototype link. Copy it from Figma's Share menu.";

// figma.com/{file,design,proto}/:key/... with an optional node-id or
// starting-point-node-id ("12-34" in links, "12:34" in the API).
export function parseFigmaUrl(input) {
  let url;
  try {
    url = new URL(String(input || "").trim());
  } catch {
    throw new FigmaError(400, NOT_A_FIGMA_LINK);
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== "https:" || !(host === "figma.com" || host.endsWith(".figma.com"))) {
    throw new FigmaError(400, NOT_A_FIGMA_LINK);
  }
  const match = /^\/(file|design|proto)\/([A-Za-z0-9]+)(\/|$)/.exec(url.pathname);
  if (!match) throw new FigmaError(400, NOT_A_FIGMA_LINK);

  const rawNode = url.searchParams.get("starting-point-node-id") || url.searchParams.get("node-id");
  const nodeId = rawNode ? rawNode.replace(/-/g, ":") : null;
  return { fileKey: match[2], nodeId };
}

// --- ordering ------------------------------------------------------------------

const FRAME_TYPES = new Set(["FRAME", "COMPONENT"]);

// The screens of a page: its top-level frames, plus frames sitting directly in
// a section (sections are how many teams group a flow on the canvas).
function topLevelFrames(page) {
  const out = [];
  for (const node of page.children || []) {
    if (FRAME_TYPES.has(node.type)) out.push(node);
    else if (node.type === "SECTION") out.push(...(node.children || []).filter((c) => FRAME_TYPES.has(c.type)));
  }
  return out;
}

function containsNode(node, id) {
  if (node.id === id) return true;
  return (node.children || []).some((child) => containsNode(child, id));
}

// Prototype destinations in document order: reactions[].actions[] (current API),
// reactions[].action (older files) and transitionNodeID (legacy).
function destinations(node, out = []) {
  for (const reaction of node.reactions || []) {
    const actions = reaction.actions || (reaction.action ? [reaction.action] : []);
    for (const action of actions) {
      if (action?.type === "NODE" && action.destinationId) out.push(action.destinationId);
    }
  }
  if (node.transitionNodeID) out.push(node.transitionNodeID);
  for (const child of node.children || []) destinations(child, out);
  return out;
}

// Rows top to bottom, then left to right inside a row. Two frames share a row
// when one starts before the row's first frame is half way down.
function readingOrder(frames) {
  const box = (f) => f.absoluteBoundingBox || { x: 0, y: 0, height: 0 };
  const byY = [...frames].sort((a, b) => box(a).y - box(b).y);
  const rows = [];
  for (const f of byY) {
    const row = rows[rows.length - 1];
    if (row && box(f).y < box(row[0]).y + box(row[0]).height / 2) row.push(f);
    else rows.push([f]);
  }
  return rows.flatMap((row) => row.sort((a, b) => box(a).x - box(b).x));
}

export function orderFlowFrames(document, nodeId) {
  const pages = (document?.children || []).filter((p) => p.type === "CANVAS");
  if (pages.length === 0) throw new FigmaError(422, "That Figma file has no pages.");

  const page = (nodeId && pages.find((p) => containsNode(p, nodeId))) || pages[0];
  const frames = topLevelFrames(page);
  if (frames.length === 0) throw new FigmaError(422, "No frames found on that Figma page.");
  const byId = new Map(frames.map((f) => [f.id, f]));

  const linked = nodeId ? frames.find((f) => containsNode(f, nodeId)) : null;
  const startId = linked?.id || page.flowStartingPoints?.find((p) => byId.has(p.nodeId))?.nodeId || null;

  let ordered = [];
  if (startId) {
    const seen = new Set();
    const visit = (id) => {
      if (seen.has(id) || ordered.length >= MAX_FLOW_FRAMES || !byId.has(id)) return;
      seen.add(id);
      ordered.push(byId.get(id));
      for (const next of destinations(byId.get(id))) visit(next);
    };
    visit(startId);
  }

  let orderSource = "prototype";
  if (ordered.length <= 1) {
    // No prototype links to follow: take the screens in canvas reading order,
    // starting at the linked frame if there was one.
    orderSource = "canvas";
    const all = readingOrder(frames);
    const from = linked ? all.indexOf(linked) : 0;
    ordered = all.slice(from).slice(0, MAX_FLOW_FRAMES);
  }

  return {
    frames: ordered.map((f) => ({ id: f.id, name: f.name || "Untitled frame" })),
    orderSource,
    totalFrames: frames.length,
  };
}

// --- network -------------------------------------------------------------------

function errorForStatus(res) {
  if (res.status === 429) {
    const retryAfter = Number(res.headers?.get?.("Retry-After"));
    return new FigmaError(
      429,
      "Figma's API limit has been reached for this token. Export the frames as images and upload them instead.",
      Number.isFinite(retryAfter) && retryAfter > 0 ? { retryAfter } : {},
    );
  }
  if (res.status === 400 || res.status === 401 || res.status === 403) {
    return new FigmaError(403, "This token can't read that file. Check it has the File content: read scope and access to the file.");
  }
  if (res.status === 404) return new FigmaError(404, "Figma file not found. Check the link.");
  return new FigmaError(502, `Figma returned an error (${res.status}). Try again, or upload the frames instead.`);
}

const TIMED_OUT = "Figma took too long to respond. Try again, or upload the frames instead.";
const FILE_TOO_LARGE =
  "That Figma file is too large to read in one go. Link to the page or frame the flow is on, or upload the frames instead.";
const RENDER_TOO_LARGE = "A rendered frame is larger than 8 MB. Export smaller frames and upload them instead.";

// Reads a body into a Buffer, stopping past maxBytes. Content-Length is checked
// first, but compressed or chunked responses don't announce their real size, so
// the count while streaming is what actually protects server memory.
async function readCapped(res, maxBytes, tooLargeMessage) {
  if (Number(res.headers?.get?.("content-length")) > maxBytes) throw new FigmaError(413, tooLargeMessage);
  if (!res.body?.getReader) return null; // non-streaming test doubles: caller uses json()/arrayBuffer()
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new FigmaError(413, tooLargeMessage);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

// Network failures and the import deadline become a 504 with an "upload
// instead" message; the underlying error is dropped (it says nothing useful
// to the user, and keeps request details out of responses).
async function figmaApi(path, token, fetchImpl, signal) {
  try {
    const res = await fetchImpl(`${FIGMA_API}${path}`, { headers: { "X-Figma-Token": token }, signal });
    if (!res.ok) throw errorForStatus(res);
    const bytes = await readCapped(res, MAX_FILE_JSON_BYTES, FILE_TOO_LARGE);
    return bytes ? JSON.parse(bytes.toString("utf8")) : await res.json();
  } catch (err) {
    if (err instanceof FigmaError) throw err;
    throw new FigmaError(504, TIMED_OUT);
  }
}

async function downloadRender(url, fetchImpl, signal) {
  let buffer;
  try {
    const res = await fetchImpl(url, { signal });
    if (!res.ok) throw new FigmaError(502, "Figma couldn't render one of the frames. Try again, or upload the frames instead.");
    buffer = (await readCapped(res, MAX_SCREENSHOT_BYTES, RENDER_TOO_LARGE)) || Buffer.from(await res.arrayBuffer());
  } catch (err) {
    if (err instanceof FigmaError) throw err;
    throw new FigmaError(504, TIMED_OUT);
  }
  const dataUrl = `data:image/jpeg;base64,${buffer.toString("base64")}`;
  try {
    parseImageDataUrl(dataUrl);
  } catch (err) {
    if (err instanceof InvalidImageError) throw new FigmaError(502, "Figma returned a frame that isn't a valid image.");
    throw err;
  }
  return dataUrl;
}

export async function fetchFigmaFlow({ url, token, fetchImpl = fetch, deadlineMs = IMPORT_DEADLINE_MS }) {
  if (!token || typeof token !== "string") throw new FigmaError(400, "A Figma personal access token is required.");
  const { fileKey, nodeId } = parseFigmaUrl(url);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deadlineMs);
  try {
    return await importFlow(fileKey, nodeId, token, fetchImpl, controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

async function importFlow(fileKey, nodeId, token, fetchImpl, signal) {
  const file = await figmaApi(`/files/${fileKey}`, token, fetchImpl, signal);
  const { frames, orderSource, totalFrames } = orderFlowFrames(file.document, nodeId);

  const params = new URLSearchParams({ ids: frames.map((f) => f.id).join(","), format: "jpg", scale: "1" });
  const rendered = await figmaApi(`/images/${fileKey}?${params}`, token, fetchImpl, signal);
  if (rendered.err) throw new FigmaError(502, "Figma couldn't render the frames. Try again, or upload the frames instead.");

  const withImages = await Promise.all(
    frames.map(async (f) => {
      const renderUrl = rendered.images?.[f.id];
      if (!renderUrl) throw new FigmaError(502, `Figma couldn't render the frame "${f.name}".`);
      return { ...f, imageDataUrl: await downloadRender(renderUrl, fetchImpl, signal) };
    }),
  );

  return { frames: withImages, orderSource, totalFrames };
}
