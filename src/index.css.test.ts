import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";

const css = readFileSync(resolve(__dirname, "./index.css"), "utf-8");

describe("index.css design tokens", () => {
  it("uses the genuinecro.com palette: bottle green, porcelain, ink, pen red", () => {
    expect(css).toContain("--background: 100 13% 95%;"); // porcelain #F3F5F2
    expect(css).toContain("--foreground: 157 25% 10%;"); // ink #13201B
    expect(css).toContain("--primary: 160 62% 14%;"); // bottle #0E3B2C
    expect(css).toContain("--muted-foreground: 155 6% 40%;"); // #5F6B66
    expect(css).toContain("--border: 140 9% 86%;"); // #D9DFDB
    expect(css).toContain("--destructive: 9 75% 45%;"); // pen red #C8361C
  });

  it("self-hosts Newsreader and Schibsted Grotesk (no third-party font CDN, no retired faces)", () => {
    expect(css).not.toContain("fonts.googleapis.com");
    expect(css).toMatch(/@font-face\s*{[^}]*font-family:\s*'Newsreader'/);
    expect(css).toMatch(/@font-face\s*{[^}]*font-family:\s*'Schibsted Grotesk'/);
    expect(css).not.toMatch(/Instrument Serif|Hanken Grotesk|Geist/);
  });

  it("sets the body font-family to Schibsted Grotesk", () => {
    expect(css).toContain("font-family: 'Schibsted Grotesk', -apple-system");
  });

  it("defines a font-display utility using Newsreader", () => {
    expect(css).toMatch(/\.font-display\s*{[^}]*font-family:\s*'Newsreader'/);
  });

  it("keeps labels in sentence case (no forced uppercase or wide tracking)", () => {
    const label = css.match(/\.text-label\s*{[^}]*}/)?.[0] ?? "";
    expect(label).not.toBe("");
    expect(label).not.toMatch(/uppercase|tracking-wide/);
  });
});
