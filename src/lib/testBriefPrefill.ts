import type { ActionItem } from "@/lib/firebase/actionItems";
import type { TestBriefPrefill } from "@/pages/workbench/TestBriefWriter";

/** What the Test brief writer starts with when an issue is turned into a test. */
export function buildTestBriefPrefill(item: ActionItem): TestBriefPrefill {
  return {
    page: item.url,
    hypothesis: item.abTest?.hypothesis?.trim() || `${item.fix} will fix "${item.title}" and lift conversions`,
    goal: item.abTest?.metric?.trim() || "Conversion rate",
  };
}
