import { ArrowRight, AlertTriangle } from "lucide-react";
import type { FlowStep } from "@/lib/mockData";

interface FlowStripProps {
  steps: FlowStep[];
  skippedSteps?: number[];
  journeyAnalyzed?: boolean;
  source?: "design" | "live";
}

const SOURCE_LABEL = { live: "Live app", design: "Design frames" } as const;

const scoreColor = (score: number) => (score >= 75 ? "text-primary" : score >= 50 ? "text-friction-med" : "text-friction-high");

// The screens of an App audit flow, in journey order, above its findings.
// Findings name their step ("Step 3 · Settings", "Journey · Step 2 → 3"),
// so this is the key for reading them.
const FlowStrip = ({ steps, skippedSteps = [], journeyAnalyzed = true, source }: FlowStripProps) => (
  <section aria-label="Flow screens" className="max-w-2xl mx-auto mb-4 [@container(min-width:54rem)]:max-w-[72rem]">
    <h2 className="text-label text-muted-foreground mb-2">
      The journey{source ? <span className="normal-case font-normal"> · {SOURCE_LABEL[source]}</span> : null}
    </h2>
    <ol className="flex items-start gap-1 overflow-x-auto pb-2">
      {steps.map((s, i) => {
        const skipped = skippedSteps.includes(s.step) || s.score === null;
        return (
          <li key={s.step} className="flex items-start gap-1 flex-shrink-0">
            {i > 0 && <ArrowRight className="h-3.5 w-3.5 text-muted-foreground mt-14" aria-hidden />}
            <figure className="w-32">
              <div className="h-28 rounded-md border border-border bg-secondary overflow-hidden">
                <img src={s.screenshotUrl} alt={`Step ${s.step}: ${s.label}`} className="w-full h-full object-cover object-top" loading="lazy" />
              </div>
              <figcaption className="mt-1.5">
                <span className="flex items-center justify-between gap-1 text-[11px]">
                  <span className="font-medium text-foreground">Step {s.step}</span>
                  {skipped ? (
                    <span className="text-muted-foreground">Not reviewed</span>
                  ) : (
                    <span className={`tabular-nums font-medium ${scoreColor(s.score as number)}`}>{s.score}</span>
                  )}
                </span>
                <span className="block text-[11px] text-muted-foreground truncate" title={s.label}>{s.label}</span>
              </figcaption>
            </figure>
          </li>
        );
      })}
    </ol>
    {!journeyAnalyzed && (
      <p className="flex items-start gap-1.5 text-xs text-muted-foreground mt-1">
        <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0 mt-px" aria-hidden />
        The journey review couldn't run this time, so the findings below cover each screen on its own. Run the flow again to review the journey.
      </p>
    )}
  </section>
);

export default FlowStrip;
