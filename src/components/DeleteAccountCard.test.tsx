import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { User } from "firebase/auth";

const deleteAccountDataMock = vi.fn();
const deleteUserMock = vi.fn();
const reauthWithCredentialMock = vi.fn();
const reauthWithPopupMock = vi.fn();
const navigateMock = vi.fn();

vi.mock("@/lib/api/account", () => ({
  DELETE_CONFIRMATION: "DELETE",
  deleteAccountData: (...args: unknown[]) => deleteAccountDataMock(...args),
}));

vi.mock("firebase/auth", () => ({
  deleteUser: (...args: unknown[]) => deleteUserMock(...args),
  reauthenticateWithCredential: (...args: unknown[]) => reauthWithCredentialMock(...args),
  reauthenticateWithPopup: (...args: unknown[]) => reauthWithPopupMock(...args),
  EmailAuthProvider: { credential: (email: string, password: string) => ({ email, password }) },
  GoogleAuthProvider: class {
    providerId = "google.com";
  },
}));

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => navigateMock,
}));

const toastWarningMock = vi.fn();
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: (...args: unknown[]) => toastWarningMock(...args) } }));

import DeleteAccountCard from "./DeleteAccountCard";

let authTime: string;

function makeUser(providerId = "password") {
  return {
    uid: "uid-1",
    email: "person@example.com",
    providerData: [{ providerId }],
    getIdTokenResult: vi.fn(async () => ({ authTime })),
    getIdToken: vi.fn(async () => "tok"),
  } as unknown as User;
}

function renderCard(user = makeUser(), hasPaidPlan = false) {
  render(
    <MemoryRouter>
      <DeleteAccountCard user={user} hasPaidPlan={hasPaidPlan} />
    </MemoryRouter>,
  );
  return user;
}

const typeConfirmation = (value = "DELETE") =>
  fireEvent.change(screen.getByLabelText(/to confirm/i), { target: { value } });
const deleteButton = () => screen.getByRole("button", { name: /delete my account/i });

describe("DeleteAccountCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authTime = new Date().toUTCString();
    deleteAccountDataMock.mockResolvedValue({ deleted: {}, screenshotsDeleted: 0, subscriptionCancelled: false });
    deleteUserMock.mockResolvedValue(undefined);
    reauthWithCredentialMock.mockResolvedValue(undefined);
    reauthWithPopupMock.mockResolvedValue(undefined);
  });

  it("stays disabled until DELETE is typed exactly", () => {
    renderCard();
    expect(deleteButton()).toBeDisabled();
    typeConfirmation("delete");
    expect(deleteButton()).toBeDisabled();
    typeConfirmation("DELETE");
    expect(deleteButton()).toBeEnabled();
  });

  it("mentions the subscription is cancelled only for a paying account", () => {
    renderCard(makeUser(), true);
    expect(screen.getByText(/PayPal subscription is cancelled first/)).toBeInTheDocument();
  });

  it("deletes the data on the server, then the login, then leaves the app", async () => {
    const user = renderCard();
    typeConfirmation();
    fireEvent.click(deleteButton());

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/", { replace: true }));
    expect(deleteAccountDataMock).toHaveBeenCalledWith(user);
    expect(deleteUserMock).toHaveBeenCalledWith(user);
    expect(deleteAccountDataMock.mock.invocationCallOrder[0]).toBeLessThan(deleteUserMock.mock.invocationCallOrder[0]);
  });

  it.each(["failed", "not_configured"])("tells the user to use the unsubscribe link when the mailing list result is %s", async (mailingList) => {
    deleteAccountDataMock.mockResolvedValueOnce({ deleted: {}, screenshotsDeleted: 0, subscriptionCancelled: false, mailingList });
    renderCard();
    typeConfirmation();
    fireEvent.click(deleteButton());

    await waitFor(() => expect(navigateMock).toHaveBeenCalled());
    expect(toastWarningMock).toHaveBeenCalledWith(expect.stringMatching(/unsubscribe link/));
  });

  it("doesn't warn when the mailing list unsubscribe worked", async () => {
    deleteAccountDataMock.mockResolvedValueOnce({ deleted: {}, screenshotsDeleted: 0, subscriptionCancelled: false, mailingList: "unsubscribed" });
    renderCard();
    typeConfirmation();
    fireEvent.click(deleteButton());

    await waitFor(() => expect(navigateMock).toHaveBeenCalled());
    expect(toastWarningMock).not.toHaveBeenCalled();
  });

  it("asks for a fresh sign-in BEFORE deleting anything when the last sign-in is old", async () => {
    authTime = new Date(Date.now() - 60 * 60 * 1000).toUTCString();
    const user = renderCard();
    typeConfirmation();
    fireEvent.click(deleteButton());

    const password = await screen.findByLabelText(/password for person@example.com/i);
    expect(deleteAccountDataMock).not.toHaveBeenCalled();

    authTime = new Date().toUTCString();
    fireEvent.change(password, { target: { value: "hunter2" } });
    fireEvent.click(screen.getByRole("button", { name: /sign in and delete account/i }));

    await waitFor(() => expect(deleteUserMock).toHaveBeenCalledWith(user));
    expect(reauthWithCredentialMock).toHaveBeenCalledWith(user, { email: "person@example.com", password: "hunter2" });
    expect(deleteAccountDataMock).toHaveBeenCalledTimes(1);
  });

  it("uses the Google popup to sign in again for a Google account", async () => {
    authTime = new Date(Date.now() - 60 * 60 * 1000).toUTCString();
    const user = renderCard(makeUser("google.com"));
    typeConfirmation();
    fireEvent.click(deleteButton());

    const button = await screen.findByRole("button", { name: /sign in with google and delete account/i });
    authTime = new Date().toUTCString();
    fireEvent.click(button);

    await waitFor(() => expect(deleteUserMock).toHaveBeenCalledWith(user));
    expect(reauthWithPopupMock).toHaveBeenCalled();
  });

  it("handles auth/requires-recent-login after the data is gone by asking to sign in again", async () => {
    deleteUserMock.mockRejectedValueOnce(Object.assign(new Error("recent"), { code: "auth/requires-recent-login" }));
    renderCard();
    typeConfirmation();
    fireEvent.click(deleteButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(/data has been deleted\. sign in again/i);
    fireEvent.change(screen.getByLabelText(/password for/i), { target: { value: "pw" } });
    fireEvent.click(screen.getByRole("button", { name: /sign in and delete account/i }));

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/", { replace: true }));
    expect(deleteUserMock).toHaveBeenCalledTimes(2);
  });

  it("shows a wrong password and stays on the sign-in step", async () => {
    authTime = new Date(Date.now() - 60 * 60 * 1000).toUTCString();
    reauthWithCredentialMock.mockRejectedValueOnce(Object.assign(new Error("x"), { code: "auth/invalid-credential" }));
    renderCard();
    typeConfirmation();
    fireEvent.click(deleteButton());

    fireEvent.change(await screen.findByLabelText(/password for/i), { target: { value: "nope" } });
    fireEvent.click(screen.getByRole("button", { name: /sign in and delete account/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("That password isn't right.");
    expect(deleteAccountDataMock).not.toHaveBeenCalled();
  });

  it("shows the server's message and keeps the login when the server refuses", async () => {
    deleteAccountDataMock.mockRejectedValueOnce(new Error("We couldn't cancel your PayPal subscription, so nothing has been deleted."));
    renderCard();
    typeConfirmation();
    fireEvent.click(deleteButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't cancel your PayPal subscription/);
    expect(deleteUserMock).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });
});
