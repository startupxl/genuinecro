import type { ReactNode } from "react";

/**
 * Page width for screens inside AppShell. Every page starts at the same left edge;
 * the width depends on what the page holds:
 * - wide: card grids, dashboards and tables. Grows with the screen, capped so rows don't sprawl on ultra-wide monitors.
 * - default: lists with a side column.
 * - narrow: forms and prose, kept to a readable line length.
 */
const widths = {
  wide: "max-w-[1600px]",
  default: "max-w-6xl",
  narrow: "max-w-3xl",
} as const;

interface PageContainerProps {
  children: ReactNode;
  width?: keyof typeof widths;
  className?: string;
}

const PageContainer = ({ children, width = "default", className = "" }: PageContainerProps) => (
  <div className={`w-full p-6 ${widths[width]} ${className}`.trim()}>{children}</div>
);

export default PageContainer;
