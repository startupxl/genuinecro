import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/hooks/useAuth";
import { saveSiteSettings, type SiteSettings, type SiteSettingsUpdate, type SiteType } from "@/lib/firebase/siteSettings";
import { CONVERSION_VALUE_FIELDS, type ConversionValueField } from "@/lib/conversionValueFields";

const SITE_TYPE_OPTIONS: { value: SiteType; label: string }[] = [
  { value: "ecommerce", label: "E-commerce" },
  { value: "saas", label: "SaaS / Subscription" },
  { value: "lead-gen", label: "Lead generation" },
  { value: "content", label: "Content / Media" },
  { value: "marketplace", label: "Marketplace" },
  { value: "other", label: "Other" },
];

// Optional inputs for valuing A/B test results: what one extra conversion is worth.
const CONVERSION_VALUE_INPUTS: {
  field: ConversionValueField;
  label: string;
  placeholder: string;
  max?: number;
  step?: string;
}[] = [
  { field: "contributionMargin", label: "Contribution margin (%)", placeholder: "e.g. 40", max: 100 },
  { field: "newCustomerShare", label: "Share of orders from new customers (%)", placeholder: "e.g. 60", max: 100 },
  { field: "futureOrdersPerNewCustomer", label: "Future orders per new customer", placeholder: "e.g. 0.8", step: "0.1" },
  { field: "monthlyAdSpend", label: "Ad spend a month ($)", placeholder: "e.g. 70000" },
  { field: "cac", label: "Cost to acquire a customer, CAC ($)", placeholder: "e.g. 31" },
];

type ConversionValueDraft = Record<ConversionValueField, string>;

const EMPTY_CONVERSION_VALUE_DRAFT = Object.fromEntries(CONVERSION_VALUE_FIELDS.map((f) => [f, ""])) as ConversionValueDraft;

/** A usable value for an optional field, or null when blank or out of range. */
function parseConversionValue(raw: string, max?: number): number | null {
  if (raw.trim() === "") return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || (max !== undefined && n > max)) return null;
  return n;
}

interface SiteSettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  domain: string;
  initialSettings: SiteSettings | null;
  onSaved: (settings: SiteSettings) => void;
}

const SiteSettingsDialog = ({ open, onOpenChange, domain, initialSettings, onSaved }: SiteSettingsDialogProps) => {
  const { user } = useAuth();
  const [monthlyTraffic, setMonthlyTraffic] = useState("");
  const [averageOrderValue, setAverageOrderValue] = useState("");
  const [baselineConversionRate, setBaselineConversionRate] = useState("");
  const [siteType, setSiteType] = useState<SiteType | "">("");
  const [conversionValue, setConversionValue] = useState<ConversionValueDraft>(EMPTY_CONVERSION_VALUE_DRAFT);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setMonthlyTraffic(initialSettings?.monthlyTraffic?.toString() ?? "");
    setAverageOrderValue(initialSettings?.averageOrderValue?.toString() ?? "");
    setBaselineConversionRate(initialSettings?.baselineConversionRate?.toString() ?? "");
    setSiteType(initialSettings?.siteType ?? "");
    setConversionValue(
      Object.fromEntries(
        CONVERSION_VALUE_FIELDS.map((f) => [f, initialSettings?.[f]?.toString() ?? ""])
      ) as ConversionValueDraft
    );
  }, [initialSettings, open]);

  const revenueFieldsComplete = monthlyTraffic !== "" && averageOrderValue !== "" && baselineConversionRate !== "";
  const conversionValueChanged = CONVERSION_VALUE_INPUTS.some(
    ({ field, max }) => parseConversionValue(conversionValue[field], max) !== (initialSettings?.[field] ?? null)
  );
  const isComplete = revenueFieldsComplete || siteType !== "" || conversionValueChanged;

  const handleSave = async () => {
    if (!user || !isComplete) return;
    const settings: SiteSettings = {};
    if (revenueFieldsComplete) {
      settings.monthlyTraffic = Number(monthlyTraffic);
      settings.averageOrderValue = Number(averageOrderValue);
      settings.baselineConversionRate = Number(baselineConversionRate);
    }
    if (siteType !== "") settings.siteType = siteType;
    const update: SiteSettingsUpdate = { ...settings };
    for (const { field, max } of CONVERSION_VALUE_INPUTS) {
      const value = parseConversionValue(conversionValue[field], max);
      if (value !== null) {
        settings[field] = value;
        update[field] = value;
      } else if (initialSettings?.[field] !== undefined) {
        update[field] = null; // cleared: remove the stored value
      }
    }
    // The save merges into the stored doc, so report the merged result.
    const saved: SiteSettings = { ...(initialSettings ?? {}), ...settings };
    for (const field of CONVERSION_VALUE_FIELDS) {
      if (update[field] === null) delete saved[field];
    }
    setSaving(true);
    try {
      await saveSiteSettings(user.uid, domain, update);
      onSaved(saved);
      onOpenChange(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Site settings for {domain}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div>
            <label htmlFor="site-type" className="text-[13px] font-medium text-foreground block mb-1.5">
              Site type
            </label>
            <select
              id="site-type"
              value={siteType}
              onChange={(e) => setSiteType(e.target.value as SiteType | "")}
              className="field w-full"
            >
              <option value="">Select a site type…</option>
              {SITE_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="text-[10px] text-muted-foreground mt-1">
              Used to tailor recommendations to your business model on future audits of this site.
            </p>
          </div>
          <div className="pt-2 border-t border-border/50">
            <p className="text-xs text-muted-foreground mb-3">
              Revenue inputs — used for the revenue what-if on each issue, which shows what a conversion lift you choose would be worth per month.
            </p>
          </div>
          <div>
            <label htmlFor="monthly-traffic" className="text-[13px] font-medium text-foreground block mb-1.5">
              Monthly traffic (visits)
            </label>
            <input
              id="monthly-traffic"
              type="number"
              value={monthlyTraffic}
              onChange={(e) => setMonthlyTraffic(e.target.value)}
              className="field w-full"
              placeholder="e.g. 50000"
            />
          </div>
          <div>
            <label htmlFor="average-order-value" className="text-[13px] font-medium text-foreground block mb-1.5">
              Average order value ($)
            </label>
            <input
              id="average-order-value"
              type="number"
              value={averageOrderValue}
              onChange={(e) => setAverageOrderValue(e.target.value)}
              className="field w-full"
              placeholder="e.g. 80"
            />
          </div>
          <div>
            <label htmlFor="baseline-conversion-rate" className="text-[13px] font-medium text-foreground block mb-1.5">
              Baseline conversion rate (%)
            </label>
            <input
              id="baseline-conversion-rate"
              type="number"
              value={baselineConversionRate}
              onChange={(e) => setBaselineConversionRate(e.target.value)}
              className="field w-full"
              placeholder="e.g. 2.5"
            />
          </div>
          <div className="pt-2 border-t border-border/50">
            <p className="text-xs text-muted-foreground">
              What one extra order is worth (optional) — used to value A/B test results. With a margin, results are
              shown as contribution; without one, as revenue before costs. Ad spend or CAC is shown only as a budget
              comparison, never added to the value.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {CONVERSION_VALUE_INPUTS.map(({ field, label, placeholder, max, step }) => (
              <div key={field}>
                <label htmlFor={`site-${field}`} className="text-[13px] font-medium text-foreground block mb-1.5">
                  {label}
                </label>
                <input
                  id={`site-${field}`}
                  type="number"
                  min={0}
                  max={max}
                  step={step}
                  value={conversionValue[field]}
                  onChange={(e) => setConversionValue((prev) => ({ ...prev, [field]: e.target.value }))}
                  className="field w-full"
                  placeholder={placeholder}
                />
              </div>
            ))}
          </div>
        </div>
        <button
          onClick={handleSave}
          disabled={!isComplete || saving}
          className="w-full h-9 text-sm font-medium rounded-md bg-primary text-primary-foreground disabled:opacity-40 disabled:cursor-not-allowed"
        >
          {saving ? "Saving…" : "Save"}
        </button>
      </DialogContent>
    </Dialog>
  );
};

export default SiteSettingsDialog;
