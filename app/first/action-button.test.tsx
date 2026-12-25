import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PotosiError } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { ActionButton, STILL_WORKING_MS } from "./action-button";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn() }) }));

const button = () => screen.getByTestId<HTMLButtonElement>("go");
const flush = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)));

/** An action that ends when the test says so. */
function pending() {
  let resolve!: (next?: string) => void;
  let reject!: (error: unknown) => void;
  const action = vi.fn(
    () =>
      new Promise<string | void>((onValue, onError) => {
        resolve = onValue;
        reject = onError;
      }),
  );
  return { action, resolve: (next?: string) => resolve(next), reject: (error: unknown) => reject(error) };
}

beforeEach(() => {
  push.mockClear();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

const show = (action: () => Promise<string | void>, props = {}) =>
  renderScreen(
    <ActionButton testId="go" action={action} {...props}>
      Sacar
    </ActionButton>,
    { locale: "es", account: null },
  );

describe("the action button", () => {
  it("answers at once, says when it takes long, and goes on", async () => {
    const work = pending();
    show(work.action);
    fireEvent.click(button());
    // Well under 300 ms: the same tick.
    expect(button().textContent).toBe("Trabajando");
    expect(button().getAttribute("aria-busy")).toBe("true");
    await act(async () => void (await vi.advanceTimersByTimeAsync(STILL_WORKING_MS - 1)));
    expect(button().textContent).toBe("Trabajando");
    await act(async () => void (await vi.advanceTimersByTimeAsync(1)));
    expect(button().textContent).toBe("Sigue trabajando");
    work.resolve("/account");
    await flush();
    expect(push).toHaveBeenCalledWith("/account");
    expect(button().textContent).toBe("Sacar");
  });

  it("takes one press at a time and keeps the focus", async () => {
    const work = pending();
    show(work.action);
    button().focus();
    fireEvent.click(button());
    fireEvent.click(button());
    expect(work.action).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(button());
    work.resolve();
    await flush();
    expect(document.activeElement).toBe(button());
    expect(push).not.toHaveBeenCalled();
  });

  it.each([
    [new PotosiError("NetworkUnavailable", "HTTP 503 at rpc"), "La red de prueba no respondió a tiempo y no se movió nada."],
    [new Error("undefined is not a function"), "Algo falló y no se movió nada."],
  ])("explains %s in one sentence and tries again", async (error, sentence) => {
    const work = pending();
    show(work.action);
    fireEvent.click(button());
    work.reject(error);
    await flush();
    expect(screen.getByRole("alert").textContent).toBe(sentence);
    expect(button().textContent).toBe("Intentar de nuevo");
    fireEvent.click(button());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(work.action).toHaveBeenCalledTimes(2);
  });

  it("does nothing while it is disabled", () => {
    const work = pending();
    show(work.action, { disabled: true });
    fireEvent.click(button());
    expect(work.action).not.toHaveBeenCalled();
    expect(button().getAttribute("aria-disabled")).toBe("true");
  });
});
