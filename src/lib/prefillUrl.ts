/**
 * Reads the `?url=` param that genuinecro.com's "paste a page link" box sends visitors here with,
 * and turns it into a URL safe to prefill the audit field with. Bare domains get https:// added
 * (the field is type="url", so they would otherwise fail the browser's own check on submit).
 * Anything that isn't a plain http(s) address on a real hostname is ignored.
 */
const MAX_LENGTH = 2048;

export function parsePrefillUrl(search: string): string | undefined {
  const raw = new URLSearchParams(search).get("url")?.trim();
  if (!raw || raw.length > MAX_LENGTH) return undefined;

  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw);
  if (hasScheme && !/^https?:\/\//i.test(raw)) return undefined;

  let parsed: URL;
  try {
    parsed = new URL(hasScheme ? raw : `https://${raw}`);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
  if (!parsed.hostname.includes(".") || parsed.hostname.startsWith(".") || parsed.hostname.endsWith(".")) return undefined;
  return parsed.href;
}
