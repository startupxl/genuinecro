import { useState } from "react";
import { Zap, FileText } from "lucide-react";
import type { ActionItem } from "@/lib/firebase/actionItems";
import type { SiteSettings } from "@/lib/firebase/siteSettings";
import type { MergedIssue } from "@/lib/actionCenter";
import { shortPagePath } from "@/lib/actionCenter";
import { computeRevenueImpact } from "@/lib/revenueImpact";
import { categoryLabels } from "@/lib/mockData";

const severity: Record<ActionItem["severity"], { label: string; text: string; rail: string }> = {
  high: { label: "High", text: "text-friction-high", rail: "before:bg-friction-high" },
  med: { label: "Medium", text: "text-friction-med", rail: "before:bg-friction-med" },
  low: { label: "Low", text: "text-friction-low", rail: "before:bg-friction-low" },
};

const effortLabel = { low: "Low effort", medium: "Medium effort", high: "High effort" } as const;

const statusOptions: { value: ActionItem["status"]; label: string }[] = [
  { value: "open", label: "To do" },
  { value: "in_progress", label: "In progress" },
  { value: "resolved", label: "Done" },
];

interface ActionItemCardProps {
  issue: MergedIssue;
  siteSettings?: SiteSettings | null;
  onStatusChange: (issue: MergedIssue, status: ActionItem["status"]) => void;
  /** Extra actions shown under the fix (the site home's next steps). */
  children?: React.ReactNode;
}

const ActionItemCard = ({ issue, siteSettings, onStatusChange, children }: ActionItemCardProps) => {
  const { item, seenCount } = issue;
  const [expanded, setExpanded] = useState(false);
  const sev = severity[item.severity] ?? severity.low;
  const revenue = computeRevenueImpact(siteSettings, item.roiEstimate);
  const page = shortPagePath(item.url);

  return (
    <article
      className={`relative flex flex-col bg-surface shadow-card rounded-lg p-5 overflow-hidden before:absolute before:inset-y-0 before:left-0 before:w-1 ${sev.rail}`}
    >
      <div className="flex items-center gap-2 text-xs mb-2">
        <span className={`font-semibold ${sev.text}`}>{sev.label}</span>
        <span className="text-muted-foreground">{categoryLabels[item.category] || item.category}</span>
        {seenCount > 1 && (
          <span className="ml-auto text-[11px] text-muted-foreground">Seen in {seenCount} checks</span>
        )}
      </div>

      <h3 className="text-base font-semibold leading-snug text-foreground mb-1.5">{item.title}</h3>

      <p className={`text-sm text-muted-foreground leading-relaxed ${expanded ? "" : "line-clamp-2"}`}>
        {item.description}
      </p>
      {item.description.length > 140 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="self-start text-xs text-primary hover:underline mt-1"
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}

      {item.fix && (
        <div className="mt-3 rounded-md bg-primary/[0.06] border border-primary/15 px-3 py-2.5">
          <p className="text-[11px] font-semibold text-primary mb-0.5">Fix</p>
          <p className="text-sm text-foreground leading-relaxed">{item.fix}</p>
        </div>
      )}

      {children}

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {item.effort && (
          <span className="inline-flex items-center gap-1">
            <Zap className="h-3 w-3" aria-hidden />
            {effortLabel[item.effort]}
          </span>
        )}
        {revenue ? (
          <span className="font-medium text-foreground">
            ${revenue.low.toLocaleString()}–${revenue.high.toLocaleString()} / month
          </span>
        ) : (
          item.roiEstimate && <span>{item.roiEstimate}</span>
        )}
        <span className="inline-flex items-center gap-1 min-w-0" title={item.url}>
          <FileText className="h-3 w-3 shrink-0" aria-hidden />
          <span className="truncate">{page}</span>
        </span>
      </div>

      <div className="mt-auto pt-4">
        <div role="group" aria-label="Status" className="inline-flex rounded-md border border-border p-0.5">
          {statusOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={item.status === option.value}
              onClick={() => onStatusChange(issue, option.value)}
              className={`text-xs px-2.5 py-1 rounded transition-colors ${
                item.status === option.value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-secondary"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
    </article>
  );
};

export default ActionItemCard;
