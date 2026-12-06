import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const getUserSettingsMock = vi.fn();

vi.mock("@/lib/userSettings", () => ({
  getUserSettings: (...args: unknown[]) => getUserSettingsMock(...args),
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: null, signOut: vi.fn(), loading: false }),
}));

vi.mock("@/hooks/useSubscription", () => ({
  useSubscription: () => ({ currentPlan: "Free", subscription: null }),
}));

vi.mock("@/hooks/usePlanCapabilities", () => ({
  usePlanCapabilities: () => ({ canMobileAnalysis: true, canComparisonAnalysis: true }),
  getUpgradeMessage: () => ({ title: "", description: "" }),
}));

import LandingView from "./LandingView";

const usage = { used: 0, limit: 1, canAnalyze: true, requiresAuth: false, requiresPaid: false };

describe("LandingView", () => {
  beforeEach(() => {
    getUserSettingsMock.mockReset().mockReturnValue({
      emailNotifications: true,
      analysisAlerts: true,
      weeklyDigest: false,
      marketingEmails: false,
      defaultDevice: "desktop",
      autoDetectPageType: true,
      language: "en",
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts with the device from saved settings", () => {
    getUserSettingsMock.mockReturnValue({
      emailNotifications: true,
      analysisAlerts: true,
      weeklyDigest: false,
      marketingEmails: false,
      defaultDevice: "both",
      autoDetectPageType: true,
      language: "en",
    });

    render(
      <MemoryRouter>
        <LandingView onAnalyze={vi.fn()} usage={usage} user={null} onSignIn={vi.fn()} />
      </MemoryRouter>
    );

    const compareButton = screen.getByText("Compare").closest("button");
    expect(compareButton).toHaveClass("bg-background");
  });

  it("does not auto-detect the page type when autoDetectPageType is off", () => {
    vi.useFakeTimers();
    getUserSettingsMock.mockReturnValue({
      emailNotifications: true,
      analysisAlerts: true,
      weeklyDigest: false,
      marketingEmails: false,
      defaultDevice: "desktop",
      autoDetectPageType: false,
      language: "en",
    });

    render(
      <MemoryRouter>
        <LandingView onAnalyze={vi.fn()} usage={usage} user={null} onSignIn={vi.fn()} />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByPlaceholderText("https://example.com"), { target: { value: "https://example.com/checkout" } });
    vi.advanceTimersByTime(600);

    expect(screen.getByText(/Navigation clarity/)).toBeInTheDocument();
  });

  it("shows the page type as an auto-detected label, not an open dropdown, by default", () => {
    render(
      <MemoryRouter>
        <LandingView onAnalyze={vi.fn()} usage={usage} user={null} onSignIn={vi.fn()} />
      </MemoryRouter>
    );

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByText("Homepage")).toBeInTheDocument();
    expect(screen.getByText("Auto-detected")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Change" })).toBeInTheDocument();
  });

  it("reveals the type dropdown when Change is clicked, and lets the user pick a type", () => {
    render(
      <MemoryRouter>
        <LandingView onAnalyze={vi.fn()} usage={usage} user={null} onSignIn={vi.fn()} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    const select = screen.getByRole("combobox");
    fireEvent.change(select, { target: { value: "checkout" } });

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.getByText("Checkout")).toBeInTheDocument();
    expect(screen.getByText("Manual")).toBeInTheDocument();
  });

  it("shows a big headline instead of repeating the logo, since the sidebar already shows it", () => {
    render(
      <MemoryRouter>
        <LandingView onAnalyze={vi.fn()} usage={usage} user={null} onSignIn={vi.fn()} />
      </MemoryRouter>
    );

    expect(screen.getAllByText("GenuineCRO")).toHaveLength(1);
    expect(screen.getByRole("heading", { name: "What’s stopping your visitors?" })).toBeInTheDocument();
  });

  it("does not make unverified claims like a specific scan duration", () => {
    render(
      <MemoryRouter>
        <LandingView onAnalyze={vi.fn()} usage={usage} user={null} onSignIn={vi.fn()} />
      </MemoryRouter>
    );

    expect(screen.queryByText(/seconds/i)).not.toBeInTheDocument();
  });

  describe("conversion goal", () => {
    it("shows a suggested conversion goal derived from the detected page type", () => {
      render(
        <MemoryRouter>
          <LandingView onAnalyze={vi.fn()} usage={usage} user={null} onSignIn={vi.fn()} />
        </MemoryRouter>
      );

      // Homepage's default suggested goal is Subscription / Signup.
      expect(screen.getByText("Sign-up or subscription")).toBeInTheDocument();
      expect(screen.getByText("Suggested")).toBeInTheDocument();
    });

    it("passes the goal through to onAnalyze on submit", () => {
      const onAnalyze = vi.fn();
      render(
        <MemoryRouter>
          <LandingView onAnalyze={onAnalyze} usage={usage} user={null} onSignIn={vi.fn()} />
        </MemoryRouter>
      );

      fireEvent.change(screen.getByPlaceholderText("https://example.com"), { target: { value: "https://example.com" } });
      fireEvent.click(screen.getByText("Analyze"));

      expect(onAnalyze).toHaveBeenCalledWith(
        "https://example.com", "homepage", "desktop", { type: "subscription", isMacro: true }
      );
    });

    it("lets the user override the suggested goal", () => {
      const onAnalyze = vi.fn();
      render(
        <MemoryRouter>
          <LandingView onAnalyze={onAnalyze} usage={usage} user={null} onSignIn={vi.fn()} />
        </MemoryRouter>
      );

      fireEvent.click(screen.getByRole("button", { name: "Change goal" }));
      const goalSelects = screen.getAllByRole("combobox");
      fireEvent.change(goalSelects[goalSelects.length - 1], { target: { value: "lead_form" } });

      expect(screen.getByText("Lead form submission")).toBeInTheDocument();
      expect(screen.getByText("Manual")).toBeInTheDocument();

      fireEvent.change(screen.getByPlaceholderText("https://example.com"), { target: { value: "https://example.com" } });
      fireEvent.click(screen.getByText("Analyze"));

      expect(onAnalyze).toHaveBeenCalledWith(
        "https://example.com", "homepage", "desktop", { type: "lead_form", isMacro: false }
      );
    });

    it("blocks submission for a Custom goal until the custom label is filled in", () => {
      const onAnalyze = vi.fn();
      render(
        <MemoryRouter>
          <LandingView onAnalyze={onAnalyze} usage={usage} user={null} onSignIn={vi.fn()} />
        </MemoryRouter>
      );

      fireEvent.click(screen.getByRole("button", { name: "Change goal" }));
      const goalSelects = screen.getAllByRole("combobox");
      fireEvent.change(goalSelects[goalSelects.length - 1], { target: { value: "custom" } });

      fireEvent.change(screen.getByPlaceholderText("https://example.com"), { target: { value: "https://example.com" } });
      fireEvent.click(screen.getByText("Analyze"));
      expect(onAnalyze).not.toHaveBeenCalled();

      fireEvent.change(screen.getByPlaceholderText("Describe the goal…"), { target: { value: "App install" } });
      fireEvent.click(screen.getByText("Analyze"));

      expect(onAnalyze).toHaveBeenCalledWith(
        "https://example.com", "homepage", "desktop", { type: "custom", isMacro: false, customLabel: "App install" }
      );
    });
  });

  it("links to the free tools hub in the footer", () => {
    render(
      <MemoryRouter>
        <LandingView onAnalyze={vi.fn()} usage={usage} user={null} onSignIn={vi.fn()} />
      </MemoryRouter>
    );
    expect(screen.getByRole("link", { name: /Free CRO Tools/i })).toHaveAttribute("href", "/free-cro-tools");
  });
});
