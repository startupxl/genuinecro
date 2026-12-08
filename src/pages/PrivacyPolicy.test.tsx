import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import PrivacyPolicy from "./PrivacyPolicy";

describe("PrivacyPolicy", () => {
  it("never displays the internal support email address in plain text, to avoid scraping/spam", () => {
    render(
      <MemoryRouter>
        <PrivacyPolicy />
      </MemoryRouter>
    );

    expect(screen.queryByText(/experiments@genuinecro\.com/i)).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain("experiments@genuinecro.com");
  });

  it("links to the Contact Us page for data-related requests instead", () => {
    render(
      <MemoryRouter>
        <PrivacyPolicy />
      </MemoryRouter>
    );

    expect(screen.getByRole("link", { name: /contact us/i })).toHaveAttribute("href", "/contact");
  });

  it("describes what is actually stored (no Supabase-era row-level security claim; screenshots are kept)", () => {
    render(
      <MemoryRouter>
        <PrivacyPolicy />
      </MemoryRouter>
    );

    expect(document.body.textContent).not.toMatch(/row-level security/i);
    expect(document.body.textContent).toMatch(/screenshots you upload to App Audit/i);
    expect(document.body.textContent).toMatch(/delete your account and all the data stored with it/i);
  });

  it("names OpenAI as the AI provider and says what is sent to it", () => {
    render(
      <MemoryRouter>
        <PrivacyPolicy />
      </MemoryRouter>
    );

    expect(document.body.textContent).toMatch(/provides our AI analysis/);
    expect(document.body.textContent).toMatch(/content of the page being analyzed, any screenshot you upload to App Audit/);
    expect(screen.getByRole("link", { name: /OpenAI's privacy policy/i })).toHaveAttribute("href", "https://openai.com/policies/privacy-policy/");
  });

  it("names every third-party service that receives user data", () => {
    render(
      <MemoryRouter>
        <PrivacyPolicy />
      </MemoryRouter>
    );

    for (const name of ["Google Firebase", "Firecrawl", "OpenAI", "PayPal", "Google Analytics", "Hostinger", "Cloudflare Turnstile", "Kit"]) {
      expect(screen.getByText(name, { selector: "strong" })).toBeInTheDocument();
    }
  });

  it("no longer lists Formspree: the contact form goes to our own inbox", () => {
    render(
      <MemoryRouter>
        <PrivacyPolicy />
      </MemoryRouter>
    );

    expect(document.body.textContent).not.toMatch(/Formspree/);
    expect(document.body.textContent).toMatch(/contact form go straight to our support inbox/);
  });
});
