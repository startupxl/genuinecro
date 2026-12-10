import * as Sentry from "@sentry/react";
import type { Breadcrumb, ErrorEvent } from "@sentry/react";

// Error reporting for the browser app. Everything here is a no-op unless
// VITE_SENTRY_DSN was set when the app was built, so local dev and tests
// never send anything.

// Collect nothing about the request or the user beyond what we set ourselves
// (the uid). Sentry's defaults would send bodies, headers, cookies, query
// strings, AI prompts and local variable values.
const DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [],
  urlQueryParams: false,
  genAI: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
};

let enabled = false;

/** Drops the query string and hash, which can carry OAuth codes, tokens or emails. */
export function stripQuery(url: string): string {
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb {
  if (!crumb.data) return crumb;
  const data = { ...crumb.data };
  for (const key of ["url", "from", "to"]) {
    if (typeof data[key] === "string") data[key] = stripQuery(data[key]);
  }
  return { ...crumb, data };
}

/** Keeps only the user's uid and removes anything else that could identify them. */
export function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
  if (event.request) {
    if (event.request.url) event.request.url = stripQuery(event.request.url);
    delete event.request.query_string;
    delete event.request.cookies;
    delete event.request.data;
    if (event.request.headers) {
      const ua = event.request.headers["User-Agent"];
      event.request.headers = ua ? { "User-Agent": ua } : {};
    }
  }
  if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb);
  return event;
}

export function initErrorTracking(
  dsn: string | undefined = import.meta.env.VITE_SENTRY_DSN,
  // For tests: e.g. a transport that captures envelopes instead of sending them.
  overrides: Partial<Sentry.BrowserOptions> = {},
): boolean {
  if (!dsn) return false;
  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    dataCollection: DATA_COLLECTION,
    // Errors only: no performance tracing or session replay.
    tracesSampleRate: 0,
    beforeSend: scrubEvent,
    beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
    ...overrides,
  });
  enabled = true;
  return true;
}

/** Ties later reports to a Firebase uid (never an email). Pass null on sign-out. */
export function setErrorTrackingUser(uid: string | null): void {
  if (!enabled) return;
  Sentry.setUser(uid ? { id: uid } : null);
}

export function reportError(error: unknown, extra?: Record<string, unknown>): void {
  if (!enabled) return;
  Sentry.captureException(error, extra ? { extra } : undefined);
}
