import * as Sentry from "@sentry/node";

// Error reporting for the Express server. A no-op unless SENTRY_DSN is set,
// so local dev and tests never send anything.
//
// Requests can carry uploaded screenshots, page HTML, emails and auth tokens,
// so reports keep only the method, the path without its query string, and
// the signed-in user's uid.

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

export function stripQuery(url) {
  if (typeof url !== "string") return url;
  const cut = url.search(/[?#]/);
  return cut === -1 ? url : url.slice(0, cut);
}

export function scrubEvent(event) {
  if (event.user) event.user = event.user.id ? { id: event.user.id } : undefined;
  if (event.request) {
    event.request = {
      method: event.request.method,
      url: stripQuery(event.request.url),
    };
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs.map((crumb) =>
      crumb.data && typeof crumb.data.url === "string"
        ? { ...crumb, data: { ...crumb.data, url: stripQuery(crumb.data.url) } }
        : crumb,
    );
  }
  return event;
}

// `overrides` is for tests, e.g. a transport that captures envelopes instead of sending them.
export function initServerErrorTracking({ dsn = process.env.SENTRY_DSN, init = Sentry.init, overrides = {} } = {}) {
  if (!dsn) return false;
  init({
    dsn,
    environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || "production",
    dataCollection: DATA_COLLECTION,
    // Errors only: no performance tracing.
    tracesSampleRate: 0,
    beforeSend: scrubEvent,
    ...overrides,
  });
  enabled = true;
  return true;
}

/** Reports an error raised while handling `req` (the uid and route are attached). */
export function reportServerError(error, req) {
  if (!enabled) return;
  Sentry.withScope((scope) => {
    if (req?.user?.uid) scope.setUser({ id: req.user.uid });
    if (req) {
      scope.setTag("route", `${req.method} ${stripQuery(req.originalUrl || req.url)}`);
    }
    Sentry.captureException(error);
  });
}
