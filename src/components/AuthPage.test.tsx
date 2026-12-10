import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

vi.mock("firebase/auth", () => ({
  signInWithEmailAndPassword: vi.fn(),
  createUserWithEmailAndPassword: vi.fn(),
  updateProfile: vi.fn(),
  sendEmailVerification: vi.fn(),
  signInWithPopup: vi.fn(),
  GoogleAuthProvider: vi.fn(() => ({})),
  sendPasswordResetEmail: vi.fn(),
}));

vi.mock("@/integrations/firebase/client", () => ({ auth: {} }));

import AuthPage from "./AuthPage";

describe("AuthPage", () => {
  it("defaults to login mode when no initialMode is given", () => {
    render(<AuthPage onBack={() => {}} />);
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toHaveAttribute("autocomplete", "current-password");
  });

  it("starts in signup mode when initialMode is 'signup'", () => {
    render(<AuthPage onBack={() => {}} initialMode="signup" />);
    expect(screen.getByRole("heading", { level: 1, name: "Create your account" })).toBeInTheDocument();
    expect(screen.getByLabelText("Full name")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toHaveAttribute("autocomplete", "new-password");
  });

  it("switches to the password reset form and back", () => {
    render(<AuthPage onBack={() => {}} />);
    fireEvent.click(screen.getByText("Forgot password?"));
    expect(screen.getByRole("heading", { level: 1, name: "Reset your password" })).toBeInTheDocument();
    fireEvent.click(screen.getByText("Back to sign in"));
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
  });

  it("shows the message it was opened with", () => {
    render(<AuthPage onBack={() => {}} message="Your results are ready. Create a free account to see them." initialMode="signup" />);
    expect(screen.getByText("Your results are ready. Create a free account to see them.")).toBeInTheDocument();
  });

  it("shows the marked-up example page from genuinecro.com with its three notes", () => {
    render(<AuthPage onBack={() => {}} />);
    const panel = screen.getByTestId("auth-preview-panel");
    expect(within(panel).getByText("What to fix first")).toBeInTheDocument();
    expect(within(panel).getByText("The button says “Submit”")).toBeInTheDocument();
    expect(within(panel).getByText("Free returns are hidden in the fine print")).toBeInTheDocument();
    expect(within(panel).getByText("Shipping cost is a surprise")).toBeInTheDocument();
    expect(within(panel).getByText("An example markup of a made-up store.")).toBeInTheDocument();
  });

  it("makes no uplift, bounce or revenue claims in the example", () => {
    render(<AuthPage onBack={() => {}} />);
    const panelText = screen.getByTestId("auth-preview-panel").textContent ?? "";
    expect(panelText).not.toMatch(/%|lift|bounce|\/\s?mo|a month|worth/i);
    // The only money figure is the made-up product's own price.
    expect(panelText.match(/\$\d[\d,]*/g)).toEqual(["$189"]);
  });
});
