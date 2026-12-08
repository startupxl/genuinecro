import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const getUserProfileMock = vi.fn();
const updateUserProfileMock = vi.fn();
const refreshProfileMock = vi.fn();
let mockCurrentPlan = "Free";
let mockSubscription: { paypal_subscription_id: string | null; status: string } | null = null;

vi.mock("@/lib/firebase/users", () => ({
  getUserProfile: (...args: unknown[]) => getUserProfileMock(...args),
  updateUserProfile: (...args: unknown[]) => updateUserProfileMock(...args),
}));

vi.mock("firebase/auth", () => ({
  updateEmail: vi.fn(),
  deleteUser: vi.fn(),
  reauthenticateWithCredential: vi.fn(),
  reauthenticateWithPopup: vi.fn(),
  EmailAuthProvider: { credential: vi.fn() },
  GoogleAuthProvider: class {},
}));

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { uid: "uid-1", email: "person@example.com", providerData: [{ providerId: "password" }] }, refreshProfile: refreshProfileMock }),
}));

vi.mock("@/hooks/useUsageTracking", () => ({
  useUsageTracking: () => ({ usage: { used: 2, limit: 10, canAnalyze: true, requiresAuth: false, requiresPaid: false, periodStart: null, periodEnd: null } }),
}));

vi.mock("@/hooks/useSubscription", () => ({
  useSubscription: () => ({ currentPlan: mockCurrentPlan, subscription: mockSubscription }),
}));

import Account from "./Account";

describe("Account page", () => {
  beforeEach(() => {
    getUserProfileMock.mockReset();
    updateUserProfileMock.mockReset();
    refreshProfileMock.mockReset();
    mockCurrentPlan = "Free";
    mockSubscription = null;
  });

  it("shows the real plan from useSubscription, not a hardcoded Free badge", async () => {
    mockCurrentPlan = "Agency";
    getUserProfileMock.mockResolvedValue({ displayName: "Person Name", email: "person@example.com", avatarUrl: null });

    render(
      <MemoryRouter>
        <Account />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText("Agency plan")).toBeInTheDocument();
    });
    expect(screen.queryByText("Free plan")).not.toBeInTheDocument();
  });

  it("loads the Firestore profile into the form fields", async () => {
    getUserProfileMock.mockResolvedValue({ displayName: "Person Name", email: "person@example.com", avatarUrl: null });

    render(
      <MemoryRouter>
        <Account />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByDisplayValue("Person Name")).toBeInTheDocument();
    });
    expect(getUserProfileMock).toHaveBeenCalledWith("uid-1");
  });

  it("refreshes the shared auth profile after saving, so the sidebar picks up the new name immediately", async () => {
    getUserProfileMock.mockResolvedValue({ displayName: "Old Name", email: "person@example.com", avatarUrl: null });
    updateUserProfileMock.mockResolvedValue(undefined);

    render(
      <MemoryRouter>
        <Account />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByDisplayValue("Old Name")).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "New Name" } });
    fireEvent.click(screen.getByRole("button", { name: /Save Changes/i }));

    await waitFor(() => {
      expect(updateUserProfileMock).toHaveBeenCalledWith("uid-1", { displayName: "New Name", avatarUrl: "" });
    });
    expect(refreshProfileMock).toHaveBeenCalled();
  });

  it("has a Delete account section with a typed confirmation", async () => {
    getUserProfileMock.mockResolvedValue({ displayName: "", email: "person@example.com", avatarUrl: null });
    render(
      <MemoryRouter>
        <Account />
      </MemoryRouter>
    );

    expect(screen.getByText("Delete account")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /delete my account/i })).toBeDisabled();
    expect(screen.queryByText(/PayPal subscription is cancelled first/)).not.toBeInTheDocument();
    await waitFor(() => expect(getUserProfileMock).toHaveBeenCalled());
  });

  it("warns that a live PayPal subscription is cancelled, but not an ended one", async () => {
    getUserProfileMock.mockResolvedValue(null);
    mockSubscription = { paypal_subscription_id: "I-1", status: "active" };
    const { unmount } = render(
      <MemoryRouter>
        <Account />
      </MemoryRouter>
    );
    expect(screen.getByText(/PayPal subscription is cancelled first/)).toBeInTheDocument();
    unmount();

    mockSubscription = { paypal_subscription_id: "I-1", status: "cancelled" };
    render(
      <MemoryRouter>
        <Account />
      </MemoryRouter>
    );
    expect(screen.queryByText(/PayPal subscription is cancelled first/)).not.toBeInTheDocument();
    await waitFor(() => expect(getUserProfileMock).toHaveBeenCalled());
  });
});
