import { reportServerError } from "../lib/errorTracking.js";

// Last Express error handler. Body-parser errors (too large, malformed JSON)
// get a clean JSON 4xx; anything else is reported and returns a generic 500.
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err?.type === "entity.too.large") {
    return res.status(413).json({ success: false, error: "That upload is too large." });
  }
  if (err?.type === "entity.parse.failed") {
    return res.status(400).json({ success: false, error: "Invalid JSON body." });
  }
  console.error("Unhandled error:", err);
  reportServerError(err, req);
  res.status(500).json({ success: false, error: "Something went wrong." });
}
