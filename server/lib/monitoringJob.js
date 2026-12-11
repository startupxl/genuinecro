import { detectMonitoringAlert } from "./monitoringCheck.js";
import { PLAN_AUDIT_LIMITS } from "../config/limits.js";
import { buildMonitoringAlertEmail } from "./monitoringEmail.js";

// Scheduled monitoring: re-scan every site whose siteSettings has
// monitoringEnabled, on a fixed interval, and alert the owner when the score
// drops or a new critical issue appears.
//
// Hostinger stops idle Node apps and cuts requests off at 120s, so there is no
// in-process timer. Instead an hPanel cron job calls POST /api/monitoring/run
// every few minutes; each call scans a small batch of the sites that are due
// (see server/routes/monitoring.js). Per-site timing lives in
// monitoringSchedule/{siteSettingsId}, so the interval is honoured however
// often cron fires.
//
// All Firestore access goes through `store` (server/lib/monitoringStore.js)
// and everything else is injected too, so this file is tested without Firebase.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export const MONITORING_PLANS = new Set(["pro", "agency"]);

function positiveNumber(raw, fallback) {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function monitoringConfig(env = process.env) {
  const intervalMs = positiveNumber(env.MONITORING_INTERVAL_DAYS, 7) * DAY;
  return {
    intervalMs,
    // A site we couldn't scan (no plan, out of quota, scan failed) is tried
    // again after this long, not a whole interval later.
    retryMs: Math.min(intervalMs, DAY),
    batchSize: Math.floor(positiveNumber(env.MONITORING_BATCH_SIZE, 1)),
    // Don't start another site after this much of a run has passed: Hostinger
    // kills requests at 120s, and one scan can take most of a minute.
    timeBudgetMs: positiveNumber(env.MONITORING_TIME_BUDGET_MS, 60_000),
    // A claimed site is skipped by other runs for this long, so two
    // overlapping cron calls never scan the same site twice.
    leaseMs: 30 * 60 * 1000,
    appUrl: env.FRONTEND_URL || "https://app.genuinecro.com",
  };
}

function toMs(value) {
  if (value == null) return NaN;
  if (typeof value === "number") return value;
  if (value instanceof Date) return value.getTime();
  if (typeof value.toMillis === "function") return value.toMillis();
  return Date.parse(value);
}

// When a site is next due. A site with no schedule yet is due now; one that
// is mid-scan (an unexpired lease) is not due until the lease runs out.
export function nextDueAt(schedule, leaseMs) {
  if (!schedule) return 0;
  const claimed = toMs(schedule.claimedAt);
  const leaseEnds = Number.isNaN(claimed) ? 0 : claimed + leaseMs;
  const next = toMs(schedule.nextRunAt);
  return Math.max(Number.isNaN(next) ? 0 : next, leaseEnds);
}

export function isDue(schedule, now, leaseMs) {
  return nextDueAt(schedule, leaseMs) <= now;
}

export function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

// Sites due now, longest-waiting first.
export function selectDueSites(sites, schedules, now, leaseMs) {
  return sites
    .map((site) => ({ site, dueAt: nextDueAt(schedules.get(site.id), leaseMs) }))
    .filter(({ dueAt }) => dueAt <= now)
    .sort((a, b) => a.dueAt - b.dueAt)
    .map(({ site }) => site);
}

// Scan one site. Returns the patch for its monitoringSchedule doc.
export async function checkSite(site, deps, config, now) {
  const { store, getPlan, claimSite, reserveQuota, refundQuota, runAudit, sendMail, isMailConfigured } = deps;
  const retryAt = now + config.retryMs;
  const base = { userId: site.userId, domain: site.domain, lastAttemptAt: now };

  const plan = await getPlan(site.userId);
  if (!MONITORING_PLANS.has(plan)) {
    return { ...base, lastStatus: "plan_required", nextRunAt: retryAt };
  }

  // The site must still hold a slot (server/lib/siteRegistry.js). A monitored
  // site was audited, so it normally does; one the owner removed in the app is
  // never re-added by a scheduled scan. Fails open like the quota check.
  if (claimSite) {
    let claim = null;
    try {
      claim = await claimSite(site.userId, site.domain, plan, { allowRemoved: false });
    } catch (err) {
      console.error(`Monitoring: site check failed for ${site.domain} (scanning anyway):`, err);
    }
    if (claim && !claim.ok) {
      if (claim.reason === "removed") return { ...base, lastStatus: "site_removed", nextRunAt: now + config.intervalMs };
      return { ...base, lastStatus: "site_limit", nextRunAt: retryAt };
    }
  }

  // The latest audit of this site is the baseline we compare against, and
  // tells us which page (URL, page type, device, goal) to re-scan.
  const latest = await store.getLatestAnalysis(site.userId, site.domain);
  if (!latest) {
    return { ...base, lastStatus: "no_baseline", nextRunAt: retryAt };
  }

  // Audited recently (by hand, or by us)? Wait until a full interval has
  // passed since then rather than spending an audit on fresh data.
  const latestAt = toMs(latest.createdAt);
  if (!Number.isNaN(latestAt) && now - latestAt < config.intervalMs) {
    return { ...base, lastStatus: "recently_audited", nextRunAt: latestAt + config.intervalMs };
  }

  const limit = PLAN_AUDIT_LIMITS[plan] ?? PLAN_AUDIT_LIMITS.free;
  let reservation = null;
  try {
    reservation = await reserveQuota(site.userId, limit, now);
  } catch (err) {
    // Same choice as the /api/analyze quota middleware: a bookkeeping outage
    // shouldn't stop the product. The per-run batch size bounds the spend.
    console.error(`Monitoring: quota check failed for ${site.domain} (scanning anyway):`, err);
  }
  if (reservation && !reservation.ok) {
    const resetsAt = Date.parse(reservation.resetsAt);
    return {
      ...base,
      lastStatus: "quota_exceeded",
      nextRunAt: Number.isNaN(resetsAt) ? retryAt : Math.max(resetsAt, retryAt),
    };
  }

  let result;
  let activeItems;
  try {
    activeItems = await store.getActiveActionItems(site.userId, site.domain);
    result = await runAudit(latest.url, latest.analysisType, latest.device, latest.conversionGoal ?? null, site.siteType);
  } catch (err) {
    if (reservation?.ref) {
      await refundQuota(reservation.ref).catch((e) => console.error("Monitoring: quota refund failed:", e));
    }
    console.error(`Monitoring: scan of ${site.domain} failed:`, err);
    return {
      ...base,
      lastStatus: "error",
      lastError: String(err?.message || err).slice(0, 300),
      nextRunAt: retryAt,
    };
  }

  // Same bookkeeping as Monitoring's "Check now": the new audit becomes the
  // site's latest score, and its findings land in the Action Center.
  await store.recordAnalysis({
    userId: site.userId,
    url: latest.url,
    analysisType: latest.analysisType,
    device: latest.device,
    conversionScore: result.conversionScore,
    categoryScores: result.categoryScores,
    technicalScore: result.technicalScore ?? undefined,
    conversionGoal: latest.conversionGoal ?? undefined,
    source: "monitoring",
  });

  const previousCriticalIssues = activeItems
    .filter((item) => item.severity === "high")
    .map((item) => ({ category: item.category, title: item.title }));
  // Unlike "Check now", skip findings that are already open for this site, so
  // a weekly re-scan doesn't pile duplicates into the Action Center.
  const openTitles = new Set(activeItems.map((item) => item.title));
  const freshFindings = result.frictionPoints.filter((fp) => !openTitles.has(fp.title));
  if (freshFindings.length > 0) {
    await store.createActionItems(site.userId, latest.url, latest.analysisType, freshFindings);
  }

  const alert = detectMonitoringAlert({
    previousScore: latest.conversionScore,
    newScore: result.conversionScore,
    previousCriticalIssues,
    newFrictionPoints: result.frictionPoints,
  });

  const done = {
    ...base,
    lastRunAt: now,
    lastScore: result.conversionScore,
    lastError: null,
    nextRunAt: now + config.intervalMs,
  };
  if (!alert) return { ...done, lastStatus: "no_change" };

  const alertDoc = {
    userId: site.userId,
    domain: site.domain,
    previousScore: latest.conversionScore,
    newScore: result.conversionScore,
    scoreDelta: alert.scoreDelta,
    newCriticalIssueTitles: alert.newCriticalIssueTitles,
    source: "scheduled",
  };
  await store.createAlert(alertDoc);

  let emailStatus = "not_configured";
  if (isMailConfigured()) {
    try {
      const to = await store.getUserEmail(site.userId);
      if (!to) {
        emailStatus = "no_address";
      } else {
        await sendMail({ to, ...buildMonitoringAlertEmail({ ...alertDoc, appUrl: config.appUrl }) });
        emailStatus = "sent";
      }
    } catch (err) {
      console.error(`Monitoring: alert email for ${site.domain} failed:`, err);
      emailStatus = "failed";
    }
  }

  return { ...done, lastStatus: "alert", lastEmailStatus: emailStatus };
}

// One cron tick: scan up to batchSize due sites, within the time budget.
export async function runMonitoringBatch(deps, config = monitoringConfig(), clock = Date.now) {
  const { store } = deps;
  const startedAt = clock();

  const sites = await store.listMonitoredSites();
  const schedules = await store.getSchedules();
  const due = selectDueSites(sites, schedules, startedAt, config.leaseMs);

  const checked = [];
  for (const site of due) {
    if (checked.length >= config.batchSize) break;
    if (checked.length > 0 && clock() - startedAt >= config.timeBudgetMs) break;

    const now = clock();
    const claimed = await store.claimSite(site, now, config.leaseMs);
    if (!claimed) continue; // another run got there first

    let patch;
    try {
      patch = await checkSite(site, deps, config, now);
    } catch (err) {
      console.error(`Monitoring: unexpected failure for ${site.domain}:`, err);
      patch = {
        userId: site.userId,
        domain: site.domain,
        lastAttemptAt: now,
        lastStatus: "error",
        lastError: String(err?.message || err).slice(0, 300),
        nextRunAt: now + config.retryMs,
      };
    }
    await store.finishSite(site, { ...patch, claimedAt: null });
    checked.push({ domain: site.domain, status: patch.lastStatus });
  }

  return {
    monitoredSites: sites.length,
    dueBefore: due.length,
    checked,
    stillDue: Math.max(0, due.length - checked.length),
  };
}
