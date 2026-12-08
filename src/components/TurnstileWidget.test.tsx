import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor, act } from "@testing-library/react";
import { createRef } from "react";
import TurnstileWidget, { type TurnstileHandle } from "./TurnstileWidget";

let options: Record<string, (token?: string) => void> & { sitekey?: string; action?: string };
const api = {
  render: vi.fn((_el: HTMLElement, opts: typeof options) => {
    options = opts;
    return "widget-1";
  }),
  reset: vi.fn(),
  remove: vi.fn(),
};

describe("TurnstileWidget", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.turnstile = api;
  });
  afterEach(() => {
    delete window.turnstile;
  });

  it("renders the widget with the site key and reports tokens", async () => {
    const onToken = vi.fn();
    render(<TurnstileWidget siteKey="site-key" action="contact" onToken={onToken} />);

    await waitFor(() => expect(api.render).toHaveBeenCalled());
    expect(options.sitekey).toBe("site-key");
    expect(options.action).toBe("contact");

    act(() => options.callback("tok-1"));
    expect(onToken).toHaveBeenLastCalledWith("tok-1");
    act(() => options["expired-callback"]());
    expect(onToken).toHaveBeenLastCalledWith(null);
    act(() => options["error-callback"]());
    expect(onToken).toHaveBeenLastCalledWith(null);
  });

  it("reset() clears the token and asks Turnstile for a new one", async () => {
    const onToken = vi.fn();
    const ref = createRef<TurnstileHandle>();
    render(<TurnstileWidget ref={ref} siteKey="k" onToken={onToken} />);
    await waitFor(() => expect(api.render).toHaveBeenCalled());

    act(() => ref.current?.reset());
    expect(onToken).toHaveBeenLastCalledWith(null);
    expect(api.reset).toHaveBeenCalledWith("widget-1");
  });

  it("removes the widget when unmounted", async () => {
    const { unmount } = render(<TurnstileWidget siteKey="k" onToken={vi.fn()} />);
    await waitFor(() => expect(api.render).toHaveBeenCalled());
    unmount();
    expect(api.remove).toHaveBeenCalledWith("widget-1");
  });

  it("loads Cloudflare's script once when it isn't on the page yet, and reports a load failure", async () => {
    delete window.turnstile;
    const onLoadError = vi.fn();
    render(<TurnstileWidget siteKey="k" onToken={vi.fn()} onLoadError={onLoadError} />);

    const script = document.head.querySelector<HTMLScriptElement>('script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]');
    expect(script?.src).toContain("render=explicit");
    act(() => script?.onerror?.(new Event("error")));
    await waitFor(() => expect(onLoadError).toHaveBeenCalled());
    script?.remove();
  });
});
