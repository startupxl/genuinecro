// Hostinger's proxy cuts every request off at 120s and the visitor gets a bare
// 504, even though the server keeps working. Routes that fetch a page and then
// ask the AI size the AI call from the time left since the request arrived
// (req.receivedAt, stamped first thing in server/app.js), and fall back to the
// built-in analysis rather than run past the cutoff.

export const REQUEST_BUDGET_MS = 110_000;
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
