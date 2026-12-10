import { useEffect, useMemo, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { listSiteSettings, type SiteSettings } from "@/lib/firebase/siteSettings";
import type { SignificanceTestResult } from "@/lib/stats/abTestStats";
import {
  checkValuationReady,
  valueTestResult,
  type BusinessInputs,
  type LiftSet,
  type TestValuation,
} from "@/lib/testValuation";

interface TestValuationPanelProps {
  controlVisitors: number;
  variantVisitors: number;
  result: SignificanceTestResult;
}

type FieldKey =
  | "plannedVisitorsPerGroup"
  | "monthlyVisitors"
  | "averageOrderValue"
  | "contributionMargin"
  | "newCustomerShare"
  | "futureOrdersPerNewCustomer"
  | "monthlyAdSpend"
  | "cac";

const FIELDS: { key: FieldKey; label: string; placeholder: string; hint?: string; max?: number; step?: string }[] = [
  {
    key: "plannedVisitorsPerGroup",
    label: "Planned visitors per group",
    placeholder: "e.g. 65000",
    hint: "From your sample size calculation, fixed before the test started.",
  },
  { key: "monthlyVisitors", label: "Visitors a month to the tested page", placeholder: "e.g. 150000" },
  { key: "averageOrderValue", label: "Average order value ($)", placeholder: "e.g. 80" },
  { key: "contributionMargin", label: "Contribution margin (%)", placeholder: "optional, e.g. 40", max: 100 },
  { key: "newCustomerShare", label: "Share of orders from new customers (%)", placeholder: "optional, e.g. 60", max: 100 },
  { key: "futureOrdersPerNewCustomer", label: "Future orders per new customer", placeholder: "optional, e.g. 0.8", step: "0.1" },
  { key: "monthlyAdSpend", label: "Ad spend a month ($)", placeholder: "optional, e.g. 70000" },
  { key: "cac", label: "Cost to acquire a customer, CAC ($)", placeholder: "optional, e.g. 31" },
];

type Draft = Record<FieldKey, string>;
const EMPTY_DRAFT = Object.fromEntries(FIELDS.map((f) => [f.key, ""])) as Draft;

function parse(raw: string, max?: number): number | undefined {
  if (raw.trim() === "") return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || (max !== undefined && n > max)) return undefined;
  return n;
}

function draftFromSettings(settings: SiteSettings, current: Draft): Draft {
  const str = (n: number | undefined) => (n === undefined ? "" : String(n));
  return {
    ...current,
    monthlyVisitors: str(settings.monthlyTraffic),
    averageOrderValue: str(settings.averageOrderValue),
    contributionMargin: str(settings.contributionMargin),
    newCustomerShare: str(settings.newCustomerShare),
    futureOrdersPerNewCustomer: str(settings.futureOrdersPerNewCustomer),
    monthlyAdSpend: str(settings.monthlyAdSpend),
    cac: str(settings.cac),
  };
}

const wholeDollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const cents = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** Rounded the way the figure deserves: these are estimates, not accounts. */
function formatMoney(value: number): string {
  const rounded = Math.abs(value) >= 1000 ? Math.round(value / 100) * 100 : Math.round(value);
  return rounded < 0 ? `−${wholeDollars.format(-rounded)}` : wholeDollars.format(rounded);
}

function formatCount(value: number): string {
  const rounded = Math.round(value);
  return rounded < 0 ? `−${count.format(-rounded)}` : count.format(rounded);
}

function formatLift(fraction: number): string {
  const pct = fraction * 100;
  return `${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(1)}%`;
}

const ROWS: { key: keyof LiftSet; label: string; emphasis?: boolean; muted?: boolean }[] = [
  { key: "conservative", label: "Conservative (low end of range)" },
  { key: "expected", label: "Expected (corrected)", emphasis: true },
  { key: "observed", label: "Observed (uncorrected)", muted: true },
  { key: "upper", label: "Upper (high end of range)" },
];

const TestValuationPanel = ({ controlVisitors, variantVisitors, result }: TestValuationPanelProps) => {
  const { user } = useAuth();
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [sites, setSites] = useState<{ domain: string; settings: SiteSettings }[]>([]);
  const [selectedSite, setSelectedSite] = useState("");

  useEffect(() => {
    if (!user) {
      setSites([]);
      return;
    }
    let cancelled = false;
    listSiteSettings(user.uid)
      .then((list) => {
        if (!cancelled) setSites(list);
      })
      .catch(() => {
        if (!cancelled) setSites([]);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const handleSiteChange = (domain: string) => {
    setSelectedSite(domain);
    const site = sites.find((s) => s.domain === domain);
    if (site) setDraft((current) => draftFromSettings(site.settings, current));
  };

  const values = useMemo(() => {
    const out: Partial<Record<FieldKey, number>> = {};
    for (const f of FIELDS) out[f.key] = parse(draft[f.key], f.max);
    return out;
  }, [draft]);

  const readiness = checkValuationReady({
    controlVisitors,
    variantVisitors,
    plannedVisitorsPerGroup: values.plannedVisitorsPerGroup,
  });

  const hasBusinessInputs = !!values.monthlyVisitors && !!values.averageOrderValue;
  const valuation: TestValuation | null =
    hasBusinessInputs && readiness.ready
      ? valueTestResult(result, {
          monthlyVisitors: values.monthlyVisitors!,
          averageOrderValue: values.averageOrderValue!,
          contributionMargin: values.contributionMargin,
          newCustomerShare: values.newCustomerShare,
          futureOrdersPerNewCustomer: values.futureOrdersPerNewCustomer,
          monthlyAdSpend: values.monthlyAdSpend,
          cac: values.cac,
        } satisfies BusinessInputs)
      : null;

  return (
    <section aria-labelledby="valuation-heading" className="mt-10 max-w-2xl">
      <h2 id="valuation-heading" className="text-lg font-medium text-foreground font-display">
        What is this result worth?
      </h2>
      <p className="text-sm text-muted-foreground mt-1">
        Turn the lift into money a year, from your own numbers. Only the order value and traffic are needed; a margin
        makes it contribution instead of revenue.
      </p>

      {sites.length > 0 && (
        <div className="mt-4 max-w-xs">
          <label htmlFor="valuation-site" className="text-[13px] font-medium text-foreground block mb-1.5">
            Fill from a site's settings
          </label>
          <select
            id="valuation-site"
            value={selectedSite}
            onChange={(e) => handleSiteChange(e.target.value)}
            className="field w-full"
          >
            <option value="">Choose a site…</option>
            {sites.map((s) => (
              <option key={s.domain} value={s.domain}>
                {s.domain}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 mt-4">
        {FIELDS.map(({ key, label, placeholder, hint, max, step }) => (
          <div key={key}>
            <label htmlFor={`valuation-${key}`} className="text-[13px] font-medium text-foreground block mb-1.5">
              {label}
            </label>
            <input
              id={`valuation-${key}`}
              type="number"
              min={0}
              max={max}
              step={step}
              value={draft[key]}
              onChange={(e) => setDraft((current) => ({ ...current, [key]: e.target.value }))}
              className="field w-full"
              placeholder={placeholder}
            />
            {hint && <p className="text-[10px] text-muted-foreground mt-1">{hint}</p>}
          </div>
        ))}
      </div>

      <div className="mt-6" aria-live="polite">
        <ValuationStatus
          readiness={readiness}
          hasBusinessInputs={hasBusinessInputs}
          controlVisitors={controlVisitors}
          variantVisitors={variantVisitors}
        />
        {valuation && <ValuationResult valuation={valuation} />}
      </div>
    </section>
  );
};

function ValuationStatus({
  readiness,
  hasBusinessInputs,
  controlVisitors,
  variantVisitors,
}: {
  readiness: ReturnType<typeof checkValuationReady>;
  hasBusinessInputs: boolean;
  controlVisitors: number;
  variantVisitors: number;
}) {
  let message: string | null = null;
  if (!readiness.sampleRatio.passed && controlVisitors + variantVisitors > 0) {
    message = `No value shown: the groups (${count.format(controlVisitors)} and ${count.format(
      variantVisitors
    )} visitors) are further apart than a 50/50 split allows (sample-ratio check p = ${readiness.sampleRatio.pValue.toPrecision(
      2
    )}). The split is likely broken. Fix it and re-run the test before valuing the result.`;
  } else if (readiness.plannedVisitorsPerGroup === null) {
    message = "Enter the planned visitors per group to value this result. Money is shown only once the test reached the size it planned.";
  } else if (!readiness.sampleSizeReached) {
    message = `No value shown yet: the test planned ${count.format(
      readiness.plannedVisitorsPerGroup
    )} visitors per group and has ${count.format(controlVisitors)} and ${count.format(
      variantVisitors
    )}. Stopping before the planned size makes false wins far more likely.`;
  } else if (!hasBusinessInputs) {
    message = "Enter the visitors a month and the average order value to value this result.";
  }
  if (!message) return null;
  return <p className="text-sm text-muted-foreground rounded-lg border border-border bg-secondary p-4">{message}</p>;
}

function ValuationResult({ valuation }: { valuation: TestValuation }) {
  const isContribution = valuation.basis === "contribution";
  const what = isContribution ? "contribution" : "revenue, before costs";
  const { yearlyValue, extraConversionsPerYear, lifts, adSpend } = valuation;
  const expectedIsLoss = yearlyValue.expected < 0;

  return (
    <div className="space-y-4">
      <div className="rounded-lg p-4 border bg-primary/[0.04] border-primary/20">
        <p className="flex items-center gap-2">
          <span className="text-label rounded border border-primary/30 px-1.5 py-0.5 text-primary">{valuation.label}</span>
          <span className="text-xs text-muted-foreground">from a randomised A/B test</span>
        </p>
        <p className="text-sm text-foreground mt-2">
          {expectedIsLoss ? (
            <>
              Shipping the variant would cost about <strong>{formatMoney(-yearlyValue.expected)} a year</strong> in {what}.
              Not shipping it avoids that loss.
            </>
          ) : (
            <>
              Expected: about <strong>{formatMoney(yearlyValue.expected)} a year</strong> in extra {what}.
            </>
          )}
        </p>
        <p className="text-xs text-muted-foreground mt-1">
          Range at 95% confidence: {formatMoney(yearlyValue.conservative)} to {formatMoney(yearlyValue.upper)} a year (
          {formatLift(lifts.conservative)} to {formatLift(lifts.upper)} lift).
        </p>
      </div>

      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-label text-muted-foreground">
            <th className="py-1.5 pr-3 font-medium">Figure</th>
            <th className="py-1.5 pr-3 font-medium text-right">Lift</th>
            <th className="py-1.5 pr-3 font-medium text-right">Extra orders a year</th>
            <th className="py-1.5 font-medium text-right">{isContribution ? "Contribution a year" : "Revenue a year, before costs"}</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((row) => (
            <tr
              key={row.key}
              className={`border-t border-border ${row.emphasis ? "font-semibold text-foreground" : row.muted ? "text-muted-foreground" : "text-foreground"}`}
            >
              <td className="py-1.5 pr-3">{row.label}</td>
              <td className="py-1.5 pr-3 text-right">{formatLift(lifts[row.key])}</td>
              <td className="py-1.5 pr-3 text-right">{formatCount(extraConversionsPerYear[row.key])}</td>
              <td className="py-1.5 text-right">{formatMoney(yearlyValue[row.key])}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="text-xs text-muted-foreground space-y-1 list-disc pl-4">
        <li>
          One extra order is worth {cents.format(valuation.valuePerConversion)}
          {isContribution ? " in contribution" : " in revenue, before costs (add a contribution margin to see profit)"}
          {valuation.includesRepeatOrders ? ", counting the repeat orders new customers place" : ""}. The baseline is the
          control group's conversion rate, over {count.format(valuation.visitorsPerYear)} visitors a year.
        </li>
        <li>
          Expected pulls the observed lift toward zero to correct for only shipping winners (the winner's curse), with
          true effects assumed to vary by about {Math.round(valuation.tau * 100)}%.
        </li>
        <li>
          "A year" assumes the effect lasts twelve months. Treat it as confirmed only for as long as a holdout group shows
          it.
        </li>
      </ul>

      {adSpend && (
        <div className="rounded-lg p-4 border border-border bg-surface">
          <p className="text-[13px] font-medium text-foreground">In ad-budget terms</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            The same customers described as a budget. Not added to the value above: that would count them twice.
          </p>
          <ul className="text-sm text-foreground mt-2 space-y-1">
            {adSpend.equivalentAdSpendPerYear !== null &&
              adSpend.extraNewCustomersPerYear !== null &&
              adSpend.extraNewCustomersPerYear > 0 && (
              <li>
                Equivalent ad spend: about {formatCount(adSpend.extraNewCustomersPerYear)} extra new customers a year would
                cost about <strong>{formatMoney(adSpend.equivalentAdSpendPerYear)}</strong> to buy with ads at a{" "}
                {cents.format(adSpend.cacBefore)} CAC.
              </li>
            )}
            <li>
              CAC at the same ad spend: {cents.format(adSpend.cacBefore)} → <strong>{cents.format(adSpend.cacAfter)}</strong>{" "}
              at the expected lift.
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}

export default TestValuationPanel;
