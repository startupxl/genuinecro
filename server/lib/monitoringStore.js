import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  query,
  where,
  orderBy,
  limit,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import { serverDb, ensureServerSignedIn } from "../firebaseServerAuth.js";
import { isDue, domainOf } from "./monitoringJob.js";

// Firestore side of the scheduled monitoring job, as the server service user
// (see the matching rules in firestore.rules). Shapes mirror what the browser
// writes in src/lib/firebase/{analyses,actionItems,monitoringAlerts}.ts so the
// app reads scheduled results exactly like "Check now" results.

const SCHEDULES = "monitoringSchedule";
const TIME_FIELDS = ["lastAttemptAt", "lastRunAt", "nextRunAt", "claimedAt"];

function toIso(value) {
  return typeof value === "number" ? new Date(value).toISOString() : value;
}

function withIsoTimes(patch) {
  const out = { ...patch };
  for (const key of TIME_FIELDS) if (key in out) out[key] = toIso(out[key]);
  return out;
}

function withoutUndefined(data) {
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined));
}

function createdAtIso(value) {
  if (!value) return null;
  if (typeof value === "string") return value;
  return typeof value.toDate === "function" ? value.toDate().toISOString() : null;
}

export function createMonitoringStore(db = serverDb) {
  const ready = () => ensureServerSignedIn();

  return {
    async listMonitoredSites() {
      await ready();
      const snap = await getDocs(query(collection(db, "siteSettings"), where("monitoringEnabled", "==", true)));
      return snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((s) => s.userId && s.domain)
        .map((s) => ({ id: s.id, userId: s.userId, domain: s.domain, siteType: s.siteType }));
    },

    async getSchedules() {
      await ready();
      const snap = await getDocs(collection(db, SCHEDULES));
      return new Map(snap.docs.map((d) => [d.id, d.data()]));
    },

    // Atomically take a site for this run; false if it's no longer due.
    async claimSite(site, now, leaseMs) {
      await ready();
      const ref = doc(db, SCHEDULES, site.id);
      return runTransaction(db, async (tx) => {
        const snap = await tx.get(ref);
        if (!isDue(snap.exists() ? snap.data() : null, now, leaseMs)) return false;
        tx.set(ref, { userId: site.userId, domain: site.domain, claimedAt: toIso(now) }, { merge: true });
        return true;
      });
    },

    async finishSite(site, patch) {
      await ready();
      await setDoc(doc(db, SCHEDULES, site.id), withIsoTimes(withoutUndefined(patch)), { merge: true });
    },

    // Same query as getRecentAnalyses in the browser; the newest non-technical
    // audit of this domain is the site's current score (groupAnalysesByDomain).
    async getLatestAnalysis(userId, domain) {
      await ready();
      const snap = await getDocs(
        query(collection(db, "analyses"), where("userId", "==", userId), orderBy("createdAt", "desc"), limit(200)),
      );
      for (const d of snap.docs) {
        const data = d.data();
        if (data.analysisType === "technical" || domainOf(data.url) !== domain) continue;
        return {
          url: data.url,
          analysisType: data.analysisType,
          device: data.device === "mobile" ? "mobile" : "desktop",
          conversionScore: data.conversionScore,
          conversionGoal: data.conversionGoal ?? null,
          createdAt: createdAtIso(data.createdAt),
        };
      }
      return null;
    },

    async getActiveActionItems(userId, domain) {
      await ready();
      const snap = await getDocs(
        query(
          collection(db, "actionItems"),
          where("userId", "==", userId),
          where("status", "in", ["open", "in_progress"]),
          orderBy("impactScore", "desc"),
        ),
      );
      return snap.docs
        .map((d) => d.data())
        .filter((item) => domainOf(item.url) === domain)
        .map((item) => ({ title: item.title, severity: item.severity, category: item.category }));
    },

    async recordAnalysis(entry) {
      await ready();
      await addDoc(collection(db, "analyses"), { ...withoutUndefined(entry), createdAt: serverTimestamp() });
    },

    async createActionItems(userId, url, analysisType, frictionPoints) {
      await ready();
      await Promise.all(
        frictionPoints.map((fp) =>
          addDoc(
            collection(db, "actionItems"),
            withoutUndefined({
              userId,
              url,
              analysisType,
              category: fp.category,
              severity: fp.severity,
              title: fp.title,
              description: fp.description,
              fix: fp.fix,
              impactScore: fp.impactScore,
              status: "open",
              createdAt: serverTimestamp(),
              selector: fp.selector,
              roiEstimate: fp.roiEstimate,
              insightCluster: fp.insightCluster,
              screenshotUrl: fp.screenshotUrl,
              sourceCitation: fp.sourceCitation,
              effort: fp.effort,
              confidence: fp.confidence,
              benchmark: fp.benchmark,
              abTest: fp.abTest,
            }),
          ),
        ),
      );
    },

    async createAlert(alert) {
      await ready();
      await addDoc(collection(db, "monitoringAlerts"), { ...alert, createdAt: serverTimestamp() });
    },

    async getUserEmail(userId) {
      await ready();
      const snap = await getDoc(doc(db, "users", userId));
      const email = snap.exists() ? snap.data().email : null;
      return typeof email === "string" && email.includes("@") ? email : null;
    },
  };
}
