import { apiFetch } from "./apiFetch";

// Site limits: each plan includes some sites (Free 1, Pro 3, Agency 10). More
// sites means the next plan up; past Agency, a custom plan (contact us). A site
// takes a slot at its first audit. Enforced by the server (server/lib/siteRegistry.js).

export interface SiteEntry {
  domain: string;
  addedAt: string | null;
}

export interface LockedSite {
  domain: string;
  removedAt: string;
  unlocksAt: string;
}

/** Where an account at its site limit goes next. */
export interface SiteUpgrade {
  action: "upgrade" | "contact";
  /** The next plan up (null for "contact"). */
  plan: string | null;
  /** Sites that plan includes. */
  sites: number | null;
}

export interface SitesSummary {
  plan: string;
  included: number;
  limit: number;
  used: number;
  available: number;
  overLimit: boolean;
  sites: SiteEntry[];
  locked: LockedSite[];
  upgrade: SiteUpgrade;
  lockDays: number;
}

/** The body of the API's 403 when an audit would need another site. */
export interface SiteLimitDetails {
  code: "site_limit_reached";
  error: string;
  domain: string;
  plan: string;
  sites: { used: number; limit: number; locked: number };
  upgrade: SiteUpgrade;
}

export class SiteLimitError extends Error {
  details: SiteLimitDetails;
  constructor(details: SiteLimitDetails) {
    super(details.error);
    this.name = "SiteLimitError";
    this.details = details;
  }
}

export function isSiteLimitBody(body: unknown): body is SiteLimitDetails {
  return Boolean(body && typeof body === "object" && (body as { code?: unknown }).code === "site_limit_reached");
}

// The site-limit prompt (SiteLimitDialog) listens for these, so every page that
// runs an audit gets the same prompt without handling it itself.
const SITE_LIMIT_EVENT = "genuinecro:site-limit";

export function reportSiteLimit(details: SiteLimitDetails): SiteLimitError {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(SITE_LIMIT_EVENT, { detail: details }));
  return new SiteLimitError(details);
}

export function onSiteLimit(listener: (details: SiteLimitDetails) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<SiteLimitDetails>).detail);
  window.addEventListener(SITE_LIMIT_EVENT, handler);
  return () => window.removeEventListener(SITE_LIMIT_EVENT, handler);
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await apiFetch(path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers as Record<string, string> | undefined) },
  });
  let body: (T & { success?: boolean; error?: string }) | null = null;
  try {
    body = await res.json();
  } catch {
    // fall through
  }
  if (!res.ok || !body || body.success === false) throw new Error(body?.error || "Something went wrong. Try again.");
  return body;
}

export const getSites = () => call<SitesSummary>("/api/sites");

export const removeSite = (domain: string) =>
  call<{ domain: string; unlocksAt: string }>(`/api/sites/${encodeURIComponent(domain)}`, { method: "DELETE" });
