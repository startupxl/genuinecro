import { describe, it, expect } from "vitest";
import { sanitizeExpectedEffect } from "./expectedEffect.js";

describe("sanitizeExpectedEffect", () => {
  it("keeps a plain-language effect", () => {
    expect(sanitizeExpectedEffect("  More visitors should see the CTA  ")).toBe("More visitors should see the CTA");
  });

  it.each(["Could increase conversion by 5-12%", "May reduce bounce by 15 percent", "3x more signups", "Worth $2,000/month"])(
    "drops an uplift figure: %s",
    (text) => {
      expect(sanitizeExpectedEffect(text)).toBe("");
    }
  );

  it("returns an empty string for missing or non-string input", () => {
    expect(sanitizeExpectedEffect(undefined)).toBe("");
    expect(sanitizeExpectedEffect(42)).toBe("");
  });
});
