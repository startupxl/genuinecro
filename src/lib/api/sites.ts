import { apiFetch } from "./apiFetch";

// Site limits: each plan includes some sites (Free 1, Pro 3, Agency 10); Pro
// and Agency can add extra sites at $29/mo each. A site takes a slot at its
// first audit. Enforced by the server (server/lib/siteRegistry.js).

export interface SiteEntry {
  domain: string;
  addedAt: string | null;
}

export interface LockedSite {
  domain: string;
  removedAt: string;
  unlocksAt: string;
}

export interface ExtraSitesState {
  status: string | null;
  /** "active" | "cancelling" | "payment_failed" | "inactive" | "none" */
  state: string;
  quantity: number;
  active_quantity: number;
  pending_quantity: number | null;
  requested_quantity: number | null;
  current_period_end: string | null;
  access_until: string | null;
}

export interface SitesSummary {
  plan: string;
  included: number;
  /** Extra sites that count on the current plan. */
  extraSites: number;
  /** Extra sites the add-on is paid for (they only count on Pro and up). */
  extraSitesPurchased: number;
  limit: number;
  used: number;
  available: number;
  overLimit: boolean;
  sites: SiteEntry[];
  locked: LockedSite[];
  addon: ExtraSitesState | null;
  extraSitePrice: number;
  maxExtraSites: number;
  lockDays: number;
  extraSitesAvailable: boolean;
}

/** The body of the API's 403 when an audit would need another site. */
export interface SiteLimitDetails {
  code: "site_limit_reached";
  error: string;
  domain: string;
  plan: string;
  sites: { used: number; limit: number; included: number; extraSites: number; locked: number };
  canBuyExtraSites: boolean;
  canUpgrade: boolean;
  extraSitePrice: number;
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

const subscriptionUrl = (query: string) => `${window.location.origin}/subscription?${query}`;
const returnUrls = () => ({ return_url: subscriptionUrl("extra_sites=approved"), cancel_url: subscriptionUrl("extra_sites=cancelled") });

export const getSites = () => call<SitesSummary>("/api/sites");

export const removeSite = (domain: string) =>
  call<{ domain: string; unlocksAt: string }>(`/api/sites/${encodeURIComponent(domain)}`, { method: "DELETE" });

export const buyExtraSites = (quantity: number) =>
  call<{ approve_url: string | null }>("/api/paypal/extra-sites/create", { method: "POST", body: JSON.stringify({ quantity, ...returnUrls() }) });

export const changeExtraSites = (quantity: number) =>
  call<{ status: "approval_required" | "active" | "unchanged"; approve_url?: string }>("/api/paypal/extra-sites/quantity", {
    method: "POST",
    body: JSON.stringify({ quantity, ...returnUrls() }),
  });

export const confirmExtraSites = () =>
  call<{ status: string; extra_sites: ExtraSitesState | null }>("/api/paypal/extra-sites/confirm", { method: "POST", body: "{}" });

export const cancelExtraSites = () =>
  call<{ status: string; extra_sites: ExtraSitesState | null }>("/api/paypal/extra-sites/cancel", { method: "POST", body: "{}" });
