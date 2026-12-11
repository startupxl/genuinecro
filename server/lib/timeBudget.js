// Hostinger's CDN (server: hcdn) cuts every request off at 60s: it answers with
// a redirect to the same URL, the browser silently re-sends the request (a
// second audit), and the visitor gets a 504 at about 2 minutes, even though
// the server keeps working. (Measured on app.genuinecro.com, 10 Dec 2026.) Routes that fetch a page and then
// ask the AI size the AI call from the time left since the request arrived
// (req.receivedAt, stamped first thing in server/app.js), and fall back to the
// built-in analysis rather than run past the cutoff.

export const REQUEST_BUDGET_MS = 55_000;
// Less than this and the AI can't finish anyway: skip it.
export const MIN_AI_MS = 5_000;

export function deadlineFor(req, now = Date.now()) {
  return (req?.receivedAt ?? now) + REQUEST_BUDGET_MS;
}

// Milliseconds the AI call may take before the deadline, or 0 when there is
// too little left to be worth starting it.
export function aiTimeLeft(deadline, now = Date.now()) {
  const left = deadline - now;
  return left >= MIN_AI_MS ? left : 0;
}
