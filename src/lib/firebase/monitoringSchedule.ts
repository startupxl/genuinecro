import { collection, query, where, getDocs } from "firebase/firestore";
import { db } from "@/integrations/firebase/client";

/** Written only by the server's scheduled monitoring job (server/lib/monitoringJob.js). */
export interface MonitoringSchedule {
  domain: string;
  nextRunAt?: string;
  lastRunAt?: string;
  lastStatus?: "no_change" | "alert" | "plan_required" | "no_baseline" | "recently_audited" | "quota_exceeded" | "site_removed" | "site_limit" | "error";
}

/** The user's automatic-check schedule, keyed by domain. */
export async function getMonitoringSchedules(userId: string): Promise<Record<string, MonitoringSchedule>> {
  const snapshot = await getDocs(query(collection(db, "monitoringSchedule"), where("userId", "==", userId)));
  const byDomain: Record<string, MonitoringSchedule> = {};
  for (const docSnap of snapshot.docs) {
    const data = docSnap.data() as MonitoringSchedule;
    if (data.domain) {
      byDomain[data.domain] = {
        domain: data.domain,
        nextRunAt: data.nextRunAt,
        lastRunAt: data.lastRunAt,
        lastStatus: data.lastStatus,
      };
    }
  }
  return byDomain;
}
