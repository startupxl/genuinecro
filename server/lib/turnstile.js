// Cloudflare Turnstile: checks the token the contact form's widget produced.
// https://developers.cloudflare.com/turnstile/get-started/server-side-validation/

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export class TurnstileUnavailableError extends Error {}

/**
 * Resolves { ok: true } for a valid token, { ok: false, codes } for a bad or
 * missing one, and { ok: true, skipped: true } when TURNSTILE_SECRET_KEY isn't
 * set (local development). Throws TurnstileUnavailableError if Cloudflare
 * can't be asked.
 */
export async function verifyTurnstile(token, remoteIp, { secret = process.env.TURNSTILE_SECRET_KEY } = {}) {
  if (!secret) return { ok: true, skipped: true };
  if (typeof token !== "string" || !token || token.length > 2048) return { ok: false, codes: ["missing-input-response"] };

  const body = new URLSearchParams({ secret, response: token });
  if (remoteIp) body.set("remoteip", remoteIp);
  // Don't hang the form if Cloudflare is slow. (AbortSignal.timeout is missing in test DOMs.)
  const signal = typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(10_000) : undefined;
  let res;
  try {
    res = await fetch(SITEVERIFY, { method: "POST", body, signal });
  } catch (err) {
    throw new TurnstileUnavailableError(`Turnstile siteverify unreachable: ${err.message}`);
  }
  if (!res.ok) throw new TurnstileUnavailableError(`Turnstile siteverify failed [${res.status}]`);
  const data = await res.json();
  return data.success === true ? { ok: true } : { ok: false, codes: data["error-codes"] || [] };
}
