import { useLayoutEffect, useRef, useState } from "react";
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

/** True when the element's text is cut off by its line clamp. */
function isClamped(el: HTMLElement | null) {
  return !!el && el.scrollHeight > el.clientHeight + 1;
}

const ActionItemCard = ({ issue, siteSettings, onStatusChange, children }: ActionItemCardProps) => {
  const { item, seenCount } = issue;
  const [expanded, setExpanded] = useState(false);
  const [clamped, setClamped] = useState(false);
  const descriptionRef = useRef<HTMLParagraphElement>(null);
  const fixRef = useRef<HTMLParagraphElement>(null);
  const sev = severity[item.severity] ?? severity.low;
  const revenue = computeRevenueImpact(siteSettings, item.roiEstimate);
  const page = shortPagePath(item.url);

  // Cards are narrow on wide screens, so measure the clamp instead of guessing from text length.
  useLayoutEffect(() => {
    if (expanded) return;
    const measure = () => setClamped(isClamped(descriptionRef.current) || isClamped(fixRef.current));
    measure();
    if (typeof ResizeObserver === "undefined" || !descriptionRef.current) return;
    const observer = new ResizeObserver(measure);
    observer.observe(descriptionRef.current);
    return () => observer.disconnect();
  }, [expanded, item.description, item.fix]);

  return (
    <article
      className={`relative flex flex-col bg-surface shadow-card rounded-lg p-4 overflow-hidden before:absolute before:inset-y-0 before:left-0 before:w-1 ${sev.rail}`}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs mb-1.5">
        <span className={`font-semibold ${sev.text}`}>{sev.label}</span>
        <span className="text-muted-foreground">{categoryLabels[item.category] || item.category}</span>
        {seenCount > 1 && <span className="text-[11px] text-muted-foreground">Seen in {seenCount} checks</span>}
        {revenue ? (
          <span className="ml-auto font-medium text-foreground">
            ${revenue.low.toLocaleString()}–${revenue.high.toLocaleString()} / month
          </span>
        ) : (
          item.roiEstimate && <span className="ml-auto text-muted-foreground">{item.roiEstimate}</span>
        )}
      </div>

      <h3 className="text-base font-semibold leading-snug text-foreground mb-1">{item.title}</h3>

      <p ref={descriptionRef} className={`text-sm text-muted-foreground leading-relaxed ${expanded ? "" : "line-clamp-2"}`}>
        {item.description}
      </p>

      {item.fix && (
        <p
          ref={fixRef}
          className={`mt-2.5 border-l-2 border-primary/40 pl-3 text-sm text-foreground leading-relaxed ${expanded ? "" : "line-clamp-3"}`}
        >
          <span className="font-semibold text-primary">Fix:</span> {item.fix}
        </p>
      )}

      {(clamped || expanded) && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="self-start text-xs text-primary hover:underline mt-1"
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}

      {children}

      {/* Effort and page on the left, status on the right: one line on desktop cards, two on phones. */}
      <div className="mt-auto pt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex flex-1 basis-36 items-center gap-x-3 min-w-0 text-xs text-muted-foreground">
          {item.effort && (
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap">
              <Zap className="h-3 w-3" aria-hidden />
              {effortLabel[item.effort]}
            </span>
          )}
          <span className="inline-flex items-center gap-1 min-w-0" title={item.url}>
            <FileText className="h-3 w-3 shrink-0" aria-hidden />
            <span className="truncate">{page}</span>
          </span>
        </div>

        <div role="group" aria-label="Status" className="inline-flex shrink-0 rounded-md border border-border p-0.5">
          {statusOptions.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={item.status === option.value}
              onClick={() => onStatusChange(issue, option.value)}
              className={`text-[11px] leading-4 px-2 py-0.5 rounded transition-colors ${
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
