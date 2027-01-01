import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CopyProvider } from "@/app/copy";
import { BondsScreen } from "@/app/first/bonds-screen";
import { LoanScreen } from "@/app/first/loan-screen";
import { SettingsScreen } from "@/app/first/settings-screen";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { COPY } from "@/lib/i18n/load";
import { MAINNET_COPY } from "@/lib/i18n/mainnet";
import { MAINNET_CAPS, MockWorld, NETWORK_KEY, SCALE, activeMode, formatWhole, mockBackend, reloadChoice, type Mode } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";
import { useActiveMode } from "../use-network";
import { NetworkBand } from "./network-bar";
import { TestnetOnly } from "./testnet-only";

vi.mock("next/navigation", () => ({ usePathname: () => "/bonds", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const turn = (value: string) => vi.stubEnv("NEXT_PUBLIC_POTOSI_MAINNET", value);

/** The real provider, whose network is the one that is chosen. Its backends are never reached: nothing is read here. */
const real = vi.hoisted(() => ({ made: [] as string[] }));
vi.mock("@/lib/potosi/soroban", async () => {
  const { MockWorld: World, mockBackend: make } = await import("@/lib/potosi");
  const backend = (mode: Mode) => () => {
    real.made.push(mode);
    return { ...make(new World()), mode, demo: null };
  };
  return { testnetBackend: backend("testnet"), mainnetBackend: backend("mainnet") };
});

const Shown = () => <output data-testid="mode">{`${usePotosi().mode} ${useActiveMode()}`}</output>;
async function open(locale: "es" | "en" | "pt" = "en") {
  const { PotosiProvider } = await import("@/app/potosi-provider");
  await act(async () => {
    render(
      <CopyProvider locale={locale} copy={COPY[locale]} mainnet={MAINNET_COPY[locale]}>
        <PotosiProvider>
          <NetworkBand />
          <Shown />
        </PotosiProvider>
      </CopyProvider>,
    );
  });
}
const press = (id: string) => act(async () => void fireEvent.click(screen.getByTestId(id)));
const mode = () => screen.getByTestId("mode").textContent;

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  real.made.length = 0;
  vi.stubEnv("NEXT_PUBLIC_POTOSI_MODE", "testnet");
  turn("on");
  reloadChoice();
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  reloadChoice();
});

describe("the switch of networks", () => {
  it.each(["es", "en", "pt"] as const)("says what is at stake before the first time in %s, and goes both ways", async (locale) => {
    const t = COPY[locale].network;
    await open(locale);
    expect(mode()).toBe("testnet testnet");
    await press("network-mainnet");
    expect(mode()).toBe("testnet testnet");
    const caps = { account: formatWhole(MAINNET_CAPS.account, locale), total: formatWhole(MAINNET_CAPS.total, locale) };
    expect(screen.getByTestId("network-points").textContent).toBe(t.ask.points.map((point) => fill(point, caps)).join(""));
    expect(screen.getByTestId("network-points").textContent).toMatch(/35.*60/);
    await press("network-stay");
    expect(mode()).toBe("testnet testnet");
    await press("network-mainnet");
    await press("network-go");
    expect(mode()).toBe("mainnet mainnet");
    expect(screen.getByTestId("mainnet-mark").textContent).toBe(t.mark);
    expect(screen.queryByTestId("test-mark")).toBeNull();
    await press("network-home");
    expect(mode()).toBe("testnet testnet");
    expect(window.localStorage.getItem(NETWORK_KEY)).toBeNull();
    // It was agreed to: nobody is asked twice.
    await press("network-mainnet");
    expect(mode()).toBe("mainnet mainnet");
    expect(real.made).toEqual(["testnet", "mainnet", "testnet", "mainnet"]);
  });

  it("remembers the choice", async () => {
    window.localStorage.setItem(NETWORK_KEY, "mainnet");
    await open();
    expect(mode()).toBe("mainnet mainnet");
  });

  it.each(["", "off", "true", "ON"])("stays in sight and goes nowhere with mainnet set to '%s'", async (value) => {
    turn(value);
    await open();
    const side = screen.getByTestId("network-mainnet");
    expect(side.title).toBe(COPY.en.network.off);
    await press("network-mainnet");
    expect(screen.getByTestId("network-off").textContent).toBe(COPY.en.network.offText);
    expect(screen.queryByTestId("network-go")).toBeNull();
    expect(mode()).toBe("testnet testnet");
  });

  it("tells whoever was on mainnet once that it was turned off", async () => {
    window.localStorage.setItem(NETWORK_KEY, "mainnet");
    turn("off");
    reloadChoice();
    await open();
    expect(activeMode()).toBe("testnet");
    expect(screen.getByTestId("network-was-off").textContent).toContain(COPY.en.network.wasOff);
    expect(real.made).toEqual(["testnet"]);
    await press("network-was-off-ok");
    expect(screen.queryByTestId("network-was-off")).toBeNull();
    cleanup();
    reloadChoice();
    await open();
    expect(screen.queryByTestId("network-was-off")).toBeNull();
  });
});

describe("what mainnet does not have", () => {
  const ME = "visitor-1";
  const on = (shown: Mode, world = new MockWorld()) => {
    world.faucet(ME, 100n * SCALE);
    world.execute(ME, { kind: "deposit", user: ME, amount: 50n * SCALE });
    world.execute(ME, { kind: "mint", user: ME, amount: 10n * SCALE });
    return { backend: { ...mockBackend(world), mode: shown, demo: null }, account: ME };
  };

  it("does not open a page that is only for test money, and offers the way back", () => {
    const shown = renderScreen(<TestnetOnly><p>inside</p></TestnetOnly>, on("mainnet"));
    expect(screen.queryByText("inside")).toBeNull();
    expect(screen.getByTestId("not-on-mainnet").textContent).toContain(COPY.en.network.only.title);
    expect(screen.getByTestId("leave-mainnet")).toBeTruthy();
    shown.unmount();
    renderScreen(<TestnetOnly><p>inside</p></TestnetOnly>, on("testnet"));
    expect(screen.getByText("inside")).toBeTruthy();
  });

  it.each([
    ["mainnet", false],
    ["testnet", true],
  ] as const)("on %s the ways to the rest are there: %s", async (shown, there) => {
    const seen = async (ui: React.ReactElement, wait: string, ids: string[]) => {
      const { unmount } = renderScreen(ui, on(shown));
      await screen.findByTestId(wait);
      for (const id of ids) expect([id, screen.queryByTestId(id) !== null]).toEqual([id, there]);
      unmount();
    };
    await seen(<SettingsScreen />, "settings-profile", ["settings-proof", "settings-accounts", "settings-break-it", "settings-advanced"]);
    await seen(<LoanScreen />, "go-give-back", ["row-helper"]);
    await seen(<BondsScreen />, "buy-bonds", ["go-sell"]);
  });
});
