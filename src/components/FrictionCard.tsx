import { motion } from "framer-motion";
import { Clock, Eye, MousePointer, Code, ScanLine, Copy, Check, Sparkles, LayoutGrid, DoorOpen, MessageSquareDiff, Filter as FilterIcon, ArrowUpFromLine, Compass, Layers, BookOpen, ListTree, Search, Heart, ShoppingCart, CreditCard, ShieldCheck, LogOut, TextCursorInput, BadgeCheck, Target, Zap, BarChart3, Globe, Gauge, StickyNote, Route } from "lucide-react";
import { useState } from "react";
import type { FrictionPoint, FrictionSeverity, EffortLevel, ConfidenceLevel } from "@/lib/mockData";
import { categoryLabels } from "@/lib/mockData";
import { displayableExpectedEffect } from "@/lib/revenueImpact";

const effortLabel: Record<EffortLevel, string> = { low: "Low effort", medium: "Medium effort", high: "High effort" };
const confidenceLabel: Record<ConfidenceLevel, string> = { low: "Low confidence", medium: "Medium confidence", high: "High confidence" };

const categoryIconMap: Record<string, React.ElementType> = {
  visual: Eye, technical: Code, ux: MousePointer, accessibility: ScanLine, performance: Clock,
  "value-proposition": Sparkles, "feature-presentation": LayoutGrid, "onboarding-friction": DoorOpen,
  "message-match": MessageSquareDiff, "conversion-funnel": FilterIcon, "bounce-risk": ArrowUpFromLine,
  navigation: Compass, "content-hierarchy": Layers, readability: BookOpen, "content-structure": ListTree,
  seo: Search, engagement: Heart, "cart-friction": ShoppingCart, "payment-ux": CreditCard,
  "trust-security": ShieldCheck, "abandonment-risk": LogOut, "form-ux": TextCursorInput,
  "trust-signals": BadgeCheck, "conversion-clarity": Target,
  // New scoring categories
  "ux-clarity": Eye, "trust-credibility": ShieldCheck, "friction-effort": Zap,
  "speed-performance": Clock, "intent-match": Target, "funnel-health": BarChart3, "user-journey": Route,
};

const severityTextClass: Record<FrictionSeverity, string> = {
  high: "text-friction-high", med: "text-friction-med", low: "text-friction-low",
};

const severityLabel: Record<FrictionSeverity, string> = {
  high: "Critical", med: "Warning", low: "Info",
};

interface FrictionCardProps {
  point: FrictionPoint;
  index: number;
  isSelected: boolean;
  onClick: () => void;
}

const FrictionCard = ({ point, index, isSelected, onClick }: FrictionCardProps) => {
  const expectedEffect = displayableExpectedEffect(point.roiEstimate);
  const [copied, setCopied] = useState(false);
  const Icon = categoryIconMap[point.category] || Eye;

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    navigator.clipboard.writeText(point.fix);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay: index * 0.05, ease: [0.25, 0.1, 0.25, 1] }}
      onClick={onClick}
      className={`group relative bg-surface p-4 pl-12 shadow-card rounded-lg transition-shadow cursor-pointer ${
        isSelected ? "shadow-card-hover ring-1 ring-primary/30" : "hover:shadow-card-hover"
      }`}
    >
      {/* Numbered pen mark, as in genuinecro.com's "What to fix first" notes: red for the top three only. */}
      <span className={`fix-pin absolute left-4 top-4 ${index < 3 ? "" : "fix-pin--quiet"}`}>{index + 1}</span>
      <div className="flex items-center justify-between mb-1.5">
        <div className="flex items-center gap-2">
          <Icon className="h-3 w-3 text-muted-foreground" />
          <span className="text-label text-muted-foreground">
            {categoryLabels[point.category] || point.category}
          </span>
          {point.insightCluster && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-secondary text-muted-foreground">
              {point.insightCluster}
            </span>
          )}
          {point.sourceCitation && (
            <span className="flex items-center gap-0.5 text-[9px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary">
              <ShieldCheck className="h-2.5 w-2.5" />
              Evidence-based
            </span>
          )}
          {point.userEvidence && (
            <span className="flex items-center gap-0.5 text-[9px] px-1.5 py-0.5 rounded-full bg-secondary text-muted-foreground">
              <StickyNote className="h-2.5 w-2.5" />
              Noted
            </span>
          )}
        </div>
        <span className={`text-[11px] font-medium ${severityTextClass[point.severity]}`}>
          {severityLabel[point.severity]}
        </span>
      </div>

      <h3 className="text-[15px] font-semibold leading-snug text-foreground mb-1">{point.title}</h3>
      <p className="text-xs text-muted-foreground leading-relaxed mb-2 line-clamp-2">
        {point.description}
      </p>

      {/* Expected effect (plain language; older invented uplift figures are hidden) */}
      {expectedEffect && (
        <p className="mb-3">
          <span className="text-[13px] font-semibold text-primary">{expectedEffect}</span>
        </p>
      )}

      {/* Affected pages (domain-aggregated view only) */}
      {point.affectedUrls && (
        <div className="flex items-center gap-1.5 mb-3 px-2 py-1 rounded-md bg-secondary w-fit">
          <Globe className="h-3 w-3 text-muted-foreground" />
          <span className="text-[11px] text-muted-foreground font-medium">
            Affects {point.affectedUrls.length} page{point.affectedUrls.length === 1 ? "" : "s"}
          </span>
        </div>
      )}

      {/* Effort & confidence */}
      {(point.effort || point.confidence) && (
        <div className="flex items-center gap-1.5 mb-3">
          {point.effort && (
            <span className="flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full bg-secondary text-muted-foreground">
              <Zap className="h-2.5 w-2.5" />
              {effortLabel[point.effort]}
            </span>
          )}
          {point.confidence && (
            <span className="flex items-center gap-1 text-[9px] px-1.5 py-0.5 rounded-full bg-secondary text-muted-foreground">
              <Gauge className="h-2.5 w-2.5" />
              {confidenceLabel[point.confidence]}
            </span>
          )}
        </div>
      )}

      <div className="flex items-center justify-between">
        <code className="text-[10px] bg-secondary px-1.5 py-0.5 rounded text-muted-foreground">
          {point.selector}
        </code>
        <button
          onClick={handleCopy}
          className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground transition-colors px-1.5 py-0.5 rounded hover:bg-secondary"
        >
          {copied ? (
            <><Check className="h-3 w-3" /> Copied</>
          ) : (
            <><Copy className="h-3 w-3" /> Copy fix</>
          )}
        </button>
      </div>
    </motion.div>
  );
};

export default FrictionCard;
