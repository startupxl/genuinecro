// Expected audit failures: the HTTP status and message a route returns as-is.
export class AuditError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "AuditError";
    this.status = status;
  }
}

export function normalizeUrl(url) {
  if (!url || typeof url !== "string") throw new AuditError(400, "URL is required");
  const trimmed = url.trim();
  return trimmed.startsWith("http://") || trimmed.startsWith("https://") ? trimmed : `https://${trimmed}`;
}
