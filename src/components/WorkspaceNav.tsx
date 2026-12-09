import { lazy, Suspense, useState } from "react";
import { useNavigate, NavLink } from "react-router-dom";
import {
  LayoutDashboard, ListChecks, ScanSearch, Radar, Filter, ArrowLeftRight, Scale, FlaskConical, Smartphone, FileText, Plus,
  LogIn, LogOut, UserCog, CreditCard, HelpCircle, Settings, ChevronUp, X, PanelLeftClose, PanelLeftOpen, Info,
  type LucideIcon,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useSubscription } from "@/hooks/useSubscription";
import { useNavSummary } from "@/hooks/useNavSummary";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import BrandLogo from "@/components/BrandLogo";
import { SITE_LINKS } from "@/lib/siteLinks";

interface NavSection {
  label: string;
  path: string;
  icon: LucideIcon;
}

const workSections: NavSection[] = [
  { label: "Dashboard", path: "/dashboard", icon: LayoutDashboard },
  { label: "Action center", path: "/action-center", icon: ListChecks },
  { label: "Audits", path: "/audits", icon: ScanSearch },
  { label: "Monitoring", path: "/monitoring", icon: Radar },
];

const toolSections: NavSection[] = [
  { label: "Funnels", path: "/funnels", icon: Filter },
  { label: "Message match", path: "/message-match", icon: ArrowLeftRight },
  { label: "Competitors", path: "/competitor-analysis", icon: Scale },
  { label: "Experiments", path: "/workbench", icon: FlaskConical },
  { label: "App audit", path: "/app-audit", icon: Smartphone },
  { label: "Reports", path: "/reports", icon: FileText },
];

const NewAuditModal = lazy(() => import("@/components/NewAuditModal"));

const ICON = "h-4 w-4 flex-shrink-0";
const STROKE = 1.75;

interface WorkspaceNavProps {
  onLogoClick?: () => void;
  onSignIn?: () => void;
  isOpen?: boolean;
  onNavigate?: () => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

const WorkspaceNav = ({ onLogoClick, onSignIn, isOpen = false, onNavigate, isCollapsed = false, onToggleCollapse }: WorkspaceNavProps) => {
  const navigate = useNavigate();
  const { user, profile, signOut } = useAuth();
  const { currentPlan, planStatus } = useSubscription();
  const summary = useNavSummary(user?.uid);
  const [auditOpen, setAuditOpen] = useState(false);

  const displayName = profile?.displayName || user?.email || "User";
  const initials = (profile?.displayName || user?.email || "U").slice(0, 2).toUpperCase();
  // Collapsing only applies on desktop; the mobile drawer always shows labels.
  const railOnly = isCollapsed ? "md:hidden" : "";
  const railLabel = isCollapsed ? "md:sr-only" : "";
  const openIssues = summary?.openIssues ?? 0;

  const handleLogoClick = () => {
    onNavigate?.();
    (onLogoClick || (() => navigate("/")))();
  };

  const handleSignIn = () => {
    onNavigate?.();
    (onSignIn || (() => navigate("/")))();
  };

  const handleNewAudit = () => {
    onNavigate?.();
    if (user) setAuditOpen(true);
    else navigate("/");
  };

  const itemClass = (isActive: boolean) =>
    `flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors ${isCollapsed ? "md:justify-center md:px-0" : ""} ${
      isActive
        ? "bg-secondary text-foreground font-medium"
        : "text-muted-foreground hover:text-foreground hover:bg-secondary/60"
    }`;

  const renderSection = (section: NavSection, badge?: number) => (
    <li key={section.path}>
      <NavLink
        to={section.path}
        onClick={() => onNavigate?.()}
        title={isCollapsed ? section.label : undefined}
        aria-label={badge ? `${section.label}, ${badge} open issue${badge === 1 ? "" : "s"}` : undefined}
        className={({ isActive }) => itemClass(isActive)}
      >
        {({ isActive }) => (
          <>
            <section.icon className={`${ICON} ${isActive ? "text-destructive" : ""}`} strokeWidth={STROKE} aria-hidden />
            <span className={`truncate ${railLabel}`}>{section.label}</span>
            {badge ? (
              <span aria-hidden className={`ml-auto rounded-full bg-secondary px-1.5 text-[11px] font-medium tabular-nums text-foreground ${railOnly}`}>
                {badge}
              </span>
            ) : null}
          </>
        )}
      </NavLink>
    </li>
  );

  return (
    <nav
      className={`fixed inset-y-0 left-0 z-40 flex w-60 flex-shrink-0 flex-col border-r border-border bg-surface transition-transform duration-200 ease-in-out md:sticky md:top-0 md:h-svh md:self-start md:translate-x-0 ${
        isOpen ? "translate-x-0" : "-translate-x-full"
      } ${isCollapsed ? "md:w-14" : "md:w-56"}`}
    >
      <div className={`flex items-center gap-1 px-3 pt-4 pb-3 ${isCollapsed ? "md:justify-center md:px-0" : ""}`}>
        <button
          onClick={handleLogoClick}
          className={`flex-1 flex items-center justify-start pl-1 hover:opacity-80 transition-opacity ${railOnly}`}
          title="Back to home"
        >
          <BrandLogo size="sm" />
        </button>
        {isOpen && (
          <button
            type="button"
            onClick={() => onNavigate?.()}
            aria-label="Close menu"
            className="md:hidden flex-shrink-0 flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary/50 hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        )}
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={isCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={isCollapsed ? "Expand sidebar" : undefined}
            className="hidden md:flex flex-shrink-0 h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary/50 hover:text-foreground transition-colors"
          >
            {isCollapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        )}
      </div>

      <div className="px-3 pb-3">
        <button
          type="button"
          onClick={handleNewAudit}
          title={isCollapsed ? "New audit" : undefined}
          className={`flex w-full items-center gap-2 rounded-md border border-input bg-surface px-2.5 py-1.5 text-sm font-medium text-foreground shadow-[var(--shadow-input)] hover:bg-secondary/60 transition-colors ${isCollapsed ? "md:justify-center md:px-0" : ""}`}
        >
          <Plus className={ICON} strokeWidth={STROKE} aria-hidden />
          <span className={railLabel}>New audit</span>
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3">
        <ul aria-label="Workspace" className="space-y-0.5">
          {workSections.map((s) => renderSection(s, s.path === "/action-center" ? openIssues : undefined))}
        </ul>

        {summary && summary.sites.length > 0 && (
          <div className={railOnly}>
            <p className="px-2.5 pt-5 pb-1.5 text-xs text-muted-foreground">Your sites</p>
            <ul aria-label="Your sites" className="space-y-0.5">
              {summary.sites.map((site) => (
                <li key={site.domain}>
                  <NavLink
                    to={`/sites/${encodeURIComponent(site.domain)}`}
                    onClick={() => onNavigate?.()}
                    className={({ isActive }) => itemClass(isActive)}
                  >
                    <span
                      aria-hidden
                      className="flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-[4px] bg-secondary text-[10px] font-medium uppercase text-foreground"
                    >
                      {site.domain.charAt(0)}
                    </span>
                    <span className="truncate">{site.domain}</span>
                    <span className="ml-auto text-xs tabular-nums text-muted-foreground">{site.score}</span>
                  </NavLink>
                </li>
              ))}
            </ul>
            {summary.totalSites > summary.sites.length && (
              <NavLink
                to="/dashboard"
                onClick={() => onNavigate?.()}
                className="mt-0.5 block rounded-md px-2.5 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary/60"
              >
                All {summary.totalSites} sites
              </NavLink>
            )}
          </div>
        )}

        <p className={`px-2.5 pt-5 pb-1.5 text-xs text-muted-foreground ${railOnly}`}>Tools</p>
        {isCollapsed && <div aria-hidden className="hidden md:block mx-2 my-3 border-t border-border" />}
        <ul aria-label="Tools" className="space-y-0.5">
          {toolSections.map((s) => renderSection(s))}
        </ul>
      </div>

      {/* Help, contact and policies: on every screen, not just the home page footer. */}
      <div className={`flex-shrink-0 border-t border-border px-4 py-2.5 ${railOnly}`}>
        <ul aria-label="Help and policies" className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] leading-tight">
          {SITE_LINKS.map((link) => (
            <li key={link.path}>
              <NavLink
                to={link.path}
                end
                onClick={() => onNavigate?.()}
                title={link.short === link.label ? undefined : link.label}
                className={({ isActive }) =>
                  isActive ? "text-foreground font-medium" : "text-muted-foreground hover:text-foreground transition-colors"
                }
              >
                {link.short}
              </NavLink>
            </li>
          ))}
        </ul>
      </div>
      {isCollapsed && (
        <div className="hidden md:flex flex-shrink-0 justify-center border-t border-border py-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Help and policies"
                title="Help and policies"
                className="flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary/60 hover:text-foreground transition-colors"
              >
                <Info className={ICON} strokeWidth={STROKE} aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="right" className="w-56">
              {SITE_LINKS.map((link) => (
                <DropdownMenuItem key={link.path} onClick={() => navigate(link.path)} className="cursor-pointer">
                  {link.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}

      <div className="flex-shrink-0">
        {user ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                title={isCollapsed ? displayName : undefined}
                className={`flex items-center gap-2 px-4 py-3 border-t border-border hover:bg-secondary/50 transition-colors w-full ${isCollapsed ? "md:justify-center md:px-0" : ""}`}
              >
                <Avatar className="h-6 w-6 flex-shrink-0">
                  <AvatarFallback className="text-[10px] bg-primary/10 text-primary font-medium">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className={`flex-1 min-w-0 text-left ${railOnly}`}>
                  <p className="text-xs font-medium text-foreground truncate">{displayName}</p>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {planStatus === "error" ? "Plan unavailable" : `${currentPlan} plan`}
                  </p>
                </div>
                <ChevronUp className={`h-3 w-3 text-muted-foreground flex-shrink-0 ${railOnly}`} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" className="w-56">
              <DropdownMenuItem onClick={() => { onNavigate?.(); navigate("/account"); }} className="cursor-pointer">
                <UserCog className="mr-2 h-4 w-4" />
                Account
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => { onNavigate?.(); navigate("/subscription"); }} className="cursor-pointer">
                <CreditCard className="mr-2 h-4 w-4" />
                Subscription
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => { onNavigate?.(); navigate("/help"); }} className="cursor-pointer">
                <HelpCircle className="mr-2 h-4 w-4" />
                Help center
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => { onNavigate?.(); navigate("/settings"); }} className="cursor-pointer">
                <Settings className="mr-2 h-4 w-4" />
                Settings
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => { onNavigate?.(); signOut(); }} className="cursor-pointer text-destructive focus:text-destructive">
                <LogOut className="mr-2 h-4 w-4" />
                Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <button
            onClick={handleSignIn}
            title={isCollapsed ? "Sign in" : undefined}
            className={`flex items-center gap-2 px-4 py-3 border-t border-border text-sm text-foreground hover:bg-secondary/50 transition-colors w-full ${isCollapsed ? "md:justify-center md:px-0" : ""}`}
          >
            <LogIn className={ICON} strokeWidth={STROKE} />
            <span className={railLabel}>Sign in</span>
          </button>
        )}
      </div>

      {auditOpen && (
        <Suspense fallback={null}>
          <NewAuditModal open={auditOpen} onOpenChange={setAuditOpen} />
        </Suspense>
      )}
    </nav>
  );
};

export default WorkspaceNav;
