import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * Displays a server-provided Title Case label (e.g. a grade like "Needs Optimization") in sentence case.
 * Use only for display: the original value is what code compares against.
 */
export function sentenceCase(label: string): string {
  return label.charAt(0) + label.slice(1).toLowerCase();
}
