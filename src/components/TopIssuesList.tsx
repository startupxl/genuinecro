import type { ActionItem } from "@/lib/firebase/actionItems";
import { categoryLabels } from "@/lib/mockData";

interface TopIssuesListProps {
  items: ActionItem[];
}

const TopIssuesList = ({ items }: TopIssuesListProps) => {
  if (items.length === 0) {
    return <p className="text-sm text-muted-foreground text-center py-8">No issues found yet.</p>;
  }

  return (
    <div className="space-y-2">
      {items.map((item, index) => (
        <div key={item.id} className="relative bg-background rounded-md p-3 pl-11">
          {/* Ranked like the "What to fix first" notes: pen red for the top three, quiet after. */}
          <span className={`fix-pin absolute left-3 top-3 ${index < 3 ? "" : "fix-pin--quiet"}`}>{index + 1}</span>
          <div className="flex items-center justify-between mb-1">
            <span className="text-label text-muted-foreground">
              {categoryLabels[item.category] ?? item.category}
            </span>
            <span className="text-xs tabular-nums font-medium text-foreground">{item.impactScore}</span>
          </div>
          <p className="text-sm font-medium text-foreground mb-1">{item.title}</p>
          <p className="text-xs text-muted-foreground">{item.fix}</p>
        </div>
      ))}
    </div>
  );
};

export default TopIssuesList;
