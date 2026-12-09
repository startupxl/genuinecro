/** Help, contact and policy pages: linked from every screen (left nav) and the home page footer. */
export interface SiteLink {
  /** Full name, for menus and tooltips. */
  label: string;
  /** Short name, for the compact link row at the bottom of the nav. */
  short: string;
  path: string;
}

export const SITE_LINKS: SiteLink[] = [
  { label: "Help center", short: "Help", path: "/help" },
  { label: "Contact us", short: "Contact", path: "/contact" },
  { label: "Free CRO tools", short: "Free tools", path: "/free-cro-tools" },
  { label: "Privacy policy", short: "Privacy", path: "/privacy" },
  { label: "Terms and conditions", short: "Terms", path: "/terms" },
  { label: "Cancellations and refunds", short: "Refunds", path: "/cancellation" },
  { label: "Delivery policy", short: "Delivery", path: "/delivery" },
];
