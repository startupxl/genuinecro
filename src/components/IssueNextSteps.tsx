import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Copy, FlaskConical, Lock, PenLine } from "lucide-react";
import { toast } from "sonner";
import { generateVariantCopy, type CopyVariant } from "@/lib/api/variantCopy";
import { buildTestBriefPrefill } from "@/lib/testBriefPrefill";
import { usePlanCapabilities, getUpgradeMessage } from "@/hooks/usePlanCapabilities";
import type { MergedIssue } from "@/lib/actionCenter";

interface IssueNextStepsProps {
  issue: MergedIssue;
}

type CopyState = { status: "idle" } | { status: "loading" } | { status: "error" } | { status: "done"; variants: CopyVariant[] };

const buttonClass =
  "inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded-md border border-border text-foreground hover:bg-secondary transition-colors disabled:opacity-50";

/** The next steps under an issue card on the site home: new copy, or a test brief. */
const IssueNextSteps = ({ issue }: IssueNextStepsProps) => {
  const navigate = useNavigate();
  const capabilities = usePlanCapabilities();
  // Same gate as the report's copy generator and the server's /api/variant-copy.
  const canWriteCopy = capabilities.canGenerateVariants;
  const showUpgrade = !capabilities.isLoading && !canWriteCopy;
  const [copyState, setCopyState] = useState<CopyState>({ status: "idle" });
  const { item } = issue;

  const writeCopy = async () => {
    setCopyState({ status: "loading" });
    try {
      const result = await generateVariantCopy({
        category: item.category,
        title: item.title,
        description: item.description,
        fix: item.fix,
      });
      setCopyState({ status: "done", variants: Array.isArray(result?.variants) ? result.variants : [] });
    } catch (err) {
      console.error("Variant copy failed:", err);
      setCopyState({ status: "error" });
    }
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Copied");
    } catch {
      toast.error("Couldn't copy. Select the text and copy it instead.");
    }
  };

  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-2">
        {canWriteCopy && (
          <button type="button" className={buttonClass} onClick={writeCopy} disabled={copyState.status === "loading"}>
            <PenLine className="h-3.5 w-3.5" aria-hidden />
            Write new copy
          </button>
        )}
        <button
          type="button"
          className={buttonClass}
          onClick={() => navigate("/workbench/test-brief-writer", { state: { prefill: buildTestBriefPrefill(item) } })}
        >
          <FlaskConical className="h-3.5 w-3.5" aria-hidden />
          Turn into a test
        </button>
      </div>

      {showUpgrade && (
        <div className="mt-2 rounded-md bg-secondary p-2.5 flex items-start gap-2">
          <Lock className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-0.5" aria-hidden />
          <div>
            <p className="text-xs font-medium text-foreground">{getUpgradeMessage("variants").title}</p>
            <p className="text-xs text-muted-foreground mt-0.5">{getUpgradeMessage("variants").description}</p>
          </div>
        </div>
      )}

      {copyState.status === "loading" && <p className="mt-2 text-xs text-muted-foreground">Writing copy…</p>}

      {copyState.status === "error" && (
        <p className="mt-2 text-xs text-destructive">
          Couldn't write copy.{" "}
          <button type="button" onClick={writeCopy} className="underline underline-offset-2">
            Try again
          </button>
        </p>
      )}

      {copyState.status === "done" && copyState.variants.length === 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          No copy came back.{" "}
          <button type="button" onClick={writeCopy} className="underline underline-offset-2">
            Try again
          </button>
        </p>
      )}

      {copyState.status === "done" && copyState.variants.length > 0 && (
        <ul className="mt-3 space-y-2">
          {copyState.variants.map((variant) => (
            <li key={variant.label} className="rounded-md border border-border px-3 py-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-muted-foreground">{variant.label}</span>
                <button
                  type="button"
                  onClick={() => copyText(variant.copy)}
                  className="inline-flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                  aria-label={`Copy ${variant.label}`}
                >
                  <Copy className="h-3 w-3" aria-hidden />
                  Copy
                </button>
              </div>
              <p className="text-sm text-foreground mt-0.5">{variant.copy}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default IssueNextSteps;
