import { afterEach, describe, expect, it, vi } from "vitest";
import { openGoogle } from "./pollar-client";

const opened = () => {
  const popup = { opener: {} as unknown, location: { href: "" }, close: vi.fn() };
  const open = vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
  return { popup, open };
};
const context = (getUrl: () => Promise<string | null>, signal = new AbortController().signal) => ({ provider: "google" as const, getUrl, redirectUri: "http://localhost:3000", signal });

afterEach(() => vi.restoreAllMocks());

describe("Google's window", () => {
  it("opens before anything is waited for, and cannot reach this page", async () => {
    const { popup, open } = opened();
    const opening = openGoogle(context(async () => "https://a.b/google"));
    expect(open).toHaveBeenCalledTimes(1);
    await opening;
    expect(popup.location.href).toBe("https://a.b/google");
    expect(popup.opener).toBeNull();
    expect(popup.close).not.toHaveBeenCalled();
  });

  it("does not stay open and empty when Pollar does not answer", async () => {
    const { popup } = opened();
    await expect(openGoogle(context(() => Promise.reject(new TypeError("Failed to fetch"))))).rejects.toThrow("Failed to fetch");
    expect(popup.close).toHaveBeenCalledTimes(1);
  });

  it("closes when the visitor cancels here", async () => {
    const { popup } = opened();
    const cancel = new AbortController();
    await openGoogle(context(async () => "https://a.b/google", cancel.signal));
    cancel.abort();
    expect(popup.close).toHaveBeenCalledTimes(1);
  });
});
