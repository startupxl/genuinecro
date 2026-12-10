import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";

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

const authState: { user: unknown; loading: boolean } = { user: null, loading: false };
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => authState }));

import SignIn from "./SignIn";

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/signin" element={<SignIn />} />
        <Route path="/signup" element={<SignIn mode="signup" />} />
        <Route path="/dashboard" element={<p>Dashboard page</p>} />
      </Routes>
    </MemoryRouter>
  );
}

describe("SignIn page", () => {
  beforeEach(() => { authState.user = null; authState.loading = false; });

  it("opens the sign-in form at /signin", () => {
    renderAt("/signin");
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeInTheDocument();
  });

  it("opens the sign-up form at /signup", () => {
    renderAt("/signup");
    expect(screen.getByRole("heading", { level: 1, name: "Create your account" })).toBeInTheDocument();
  });

  it("sends someone already signed in to the dashboard", () => {
    authState.user = { uid: "u1" };
    renderAt("/signin");
    expect(screen.getByText("Dashboard page")).toBeInTheDocument();
  });

  it("shows nothing while the sign-in state is loading", () => {
    authState.loading = true;
    const { container } = renderAt("/signin");
    expect(container).toBeEmptyDOMElement();
  });
});
