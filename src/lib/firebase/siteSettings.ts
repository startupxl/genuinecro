import { collection, deleteField, doc, getDoc, getDocs, query, setDoc, serverTimestamp, where } from "firebase/firestore";
import { db } from "@/integrations/firebase/client";
import { CONVERSION_VALUE_FIELDS, type ConversionValueField } from "@/lib/conversionValueFields";

export type SiteType = "ecommerce" | "saas" | "lead-gen" | "content" | "marketplace" | "other";

export interface SiteSettings {
  monthlyTraffic?: number;
  averageOrderValue?: number;
  baselineConversionRate?: number;
  siteType?: SiteType;
  monitoringEnabled?: boolean;
  // What one extra conversion is worth, for valuing A/B test results
  // (testValuation.ts). All optional; percentages are whole numbers.
  /** Contribution margin, %. Without it, values are revenue, before costs. */
  contributionMargin?: number;
  /** Share of orders from new customers, %. */
  newCustomerShare?: number;
  /** Further orders a new customer places. */
  futureOrdersPerNewCustomer?: number;
  /** Ad spend a month. With newCustomerShare it gives CAC. */
  monthlyAdSpend?: number;
  /** Cost to acquire a new customer, if known directly. Takes priority over monthlyAdSpend. */
  cac?: number;
}

/** Saving null for an optional conversion-value field removes it. */
export type SiteSettingsUpdate = SiteSettings & { [K in ConversionValueField]?: number | null };

function fromDoc(data: SiteSettings): SiteSettings {
  const settings: SiteSettings = {
    monthlyTraffic: data.monthlyTraffic,
    averageOrderValue: data.averageOrderValue,
    baselineConversionRate: data.baselineConversionRate,
    siteType: data.siteType,
    monitoringEnabled: data.monitoringEnabled,
  };
  for (const field of CONVERSION_VALUE_FIELDS) {
    if (typeof data[field] === "number") settings[field] = data[field];
  }
  return settings;
}

function docId(userId: string, domain: string): string {
  return `${userId}_${domain}`;
}

export async function getSiteSettings(userId: string, domain: string): Promise<SiteSettings | null> {
  const snap = await getDoc(doc(db, "siteSettings", docId(userId, domain)));
  if (!snap.exists()) return null;
  return fromDoc(snap.data() as SiteSettings);
}

/** Every site the user has saved settings for, by domain. */
export async function listSiteSettings(userId: string): Promise<{ domain: string; settings: SiteSettings }[]> {
  const snap = await getDocs(query(collection(db, "siteSettings"), where("userId", "==", userId)));
  return snap.docs
    .map((d) => {
      const data = d.data() as SiteSettings & { domain?: string };
      return { domain: data.domain ?? "", settings: fromDoc(data) };
    })
    .filter((s) => s.domain !== "")
    .sort((a, b) => a.domain.localeCompare(b.domain));
}

export async function saveSiteSettings(userId: string, domain: string, settings: SiteSettingsUpdate): Promise<void> {
  const data: Record<string, unknown> = { ...settings };
  for (const field of CONVERSION_VALUE_FIELDS) {
    if (data[field] === null) data[field] = deleteField();
  }
  await setDoc(
    doc(db, "siteSettings", docId(userId, domain)),
    { userId, domain, ...data, updatedAt: serverTimestamp() },
    { merge: true }
  );
}
