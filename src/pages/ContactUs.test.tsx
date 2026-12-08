import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const toastSuccessMock = vi.fn();
const toastErrorMock = vi.fn();

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccessMock(...args),
    error: (...args: unknown[]) => toastErrorMock(...args),
  },
}));

let mockUser: { email: string } | null = null;
let mockProfile: { displayName: string | null } | null = null;

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: mockUser, profile: mockProfile }),
}));

vi.mock("@/hooks/useSubscription", () => ({
  useSubscription: () => ({ currentPlan: "Free", subscription: null }),
}));

const fetchMock = vi.fn();
global.fetch = fetchMock as unknown as typeof fetch;

// Stand-in widget: a button that "solves" the check, plus a reset spy.
const turnstileResetMock = vi.fn();
vi.mock("@/components/TurnstileWidget", async () => {
  const React = await import("react");
  return {
    default: React.forwardRef(({ onToken }: { onToken: (t: string | null) => void }, ref) => {
      React.useImperativeHandle(ref, () => ({
        reset: () => {
          turnstileResetMock();
          onToken(null);
        },
      }));
      return <button type="button" onClick={() => onToken("turnstile-token")}>Solve check</button>;
    }),
  };
});

import ContactUs from "./ContactUs";

function fillForm() {
  fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Jane Doe" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "jane@example.com" } });
  fireEvent.click(screen.getByRole("combobox"));
  fireEvent.click(screen.getByRole("option", { name: "General inquiry" }));
  fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Something is broken." } });
}

describe("ContactUs", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    toastSuccessMock.mockReset();
    toastErrorMock.mockReset();
    mockUser = null;
    mockProfile = null;
    turnstileResetMock.mockReset();
    vi.unstubAllEnvs();
    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "");
  });

  it("pre-fills the name field from the Firestore profile, not any stale Firebase Auth displayName", () => {
    mockUser = { email: "person@example.com" };
    mockProfile = { displayName: "Real Name" };

    render(
      <MemoryRouter>
        <ContactUs />
      </MemoryRouter>
    );

    expect(screen.getByLabelText("Name")).toHaveValue("Real Name");
  });

  it("sends the message to our own server (not a third-party form service) and shows a success toast", async () => {
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });

    render(
      <MemoryRouter>
        <ContactUs />
      </MemoryRouter>
    );

    fillForm();
    fireEvent.click(screen.getByText("Send message"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/contact",
        expect.objectContaining({
          method: "POST",
          headers: expect.objectContaining({ "Content-Type": "application/json", Accept: "application/json" }),
          body: JSON.stringify({ name: "Jane Doe", email: "jane@example.com", subject: "general", message: "Something is broken.", website: "" }),
        })
      );
    });
    expect(toastSuccessMock).toHaveBeenCalledWith("Message sent! We'll get back to you within 24–48 hours.");
  });

  it("shows the server's error message when sending fails", async () => {
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ success: false, error: "Enter a valid email address." }) });

    render(
      <MemoryRouter>
        <ContactUs />
      </MemoryRouter>
    );

    fillForm();
    fireEvent.click(screen.getByText("Send message"));

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith("Enter a valid email address.");
    });
  });

  it("shows a plain error when the server can't be reached", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));

    render(
      <MemoryRouter>
        <ContactUs />
      </MemoryRouter>
    );

    fillForm();
    fireEvent.click(screen.getByText("Send message"));

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith("Couldn't send your message. Please try again in a few minutes.");
    });
    expect(toastSuccessMock).not.toHaveBeenCalled();
  });

  it("no longer sends anything to Formspree", () => {
    render(
      <MemoryRouter>
        <ContactUs />
      </MemoryRouter>
    );
    expect(document.body.innerHTML).not.toContain("formspree");
  });

  it("never displays the internal support email address in plain text, to avoid scraping/spam", () => {
    render(
      <MemoryRouter>
        <ContactUs />
      </MemoryRouter>
    );

    expect(screen.queryByText(/experiments@genuinecro\.com/i)).not.toBeInTheDocument();
    expect(document.body.innerHTML).not.toContain("experiments@genuinecro.com");
  });

  it("shows no security check when no Turnstile site key is configured", () => {
    render(
      <MemoryRouter>
        <ContactUs />
      </MemoryRouter>
    );
    expect(screen.queryByText("Solve check")).not.toBeInTheDocument();
    expect(screen.getByText("Send message").closest("button")).toBeEnabled();
  });

  it("with Turnstile on, waits for the check, sends its token, then gets a fresh one", async () => {
    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "site-key");
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ success: true }) });
    render(
      <MemoryRouter>
        <ContactUs />
      </MemoryRouter>
    );

    fillForm();
    const send = screen.getByText("Send message").closest("button")!;
    expect(send).toBeDisabled();

    fireEvent.click(screen.getByText("Solve check"));
    expect(send).toBeEnabled();
    fireEvent.click(send);

    await waitFor(() => expect(toastSuccessMock).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).turnstileToken).toBe("turnstile-token");
    expect(turnstileResetMock).toHaveBeenCalled();
    expect(screen.getByText("Send message").closest("button")).toBeDisabled();
  });

  it("gets a fresh check after a failed send too", async () => {
    vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "site-key");
    fetchMock.mockResolvedValue({ ok: false, json: async () => ({ success: false, error: "Please complete the security check and try again." }) });
    render(
      <MemoryRouter>
        <ContactUs />
      </MemoryRouter>
    );

    fillForm();
    fireEvent.click(screen.getByText("Solve check"));
    fireEvent.click(screen.getByText("Send message"));

    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith("Please complete the security check and try again."));
    expect(turnstileResetMock).toHaveBeenCalled();
  });
});
