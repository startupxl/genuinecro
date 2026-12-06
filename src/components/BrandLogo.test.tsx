import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import BrandLogo from "./BrandLogo";

describe("BrandLogo", () => {
  it("shows the GenuineCRO wordmark as text, so it reads as the brand name", () => {
    render(<BrandLogo />);
    expect(screen.getByText("GenuineCRO")).toHaveClass("brand-wordmark");
  });

  it("renders the wax seal as a decorative image (no duplicate alt text)", () => {
    const { container } = render(<BrandLogo />);
    const seal = container.querySelector("img");
    expect(seal).not.toBeNull();
    expect(seal).toHaveAttribute("alt", "");
    expect(seal?.getAttribute("src")).toMatch(/seal/);
  });

  it("supports a smaller size", () => {
    const { container } = render(<BrandLogo size="sm" />);
    expect(container.querySelector("img")).toHaveAttribute("width", "28");
  });
});
