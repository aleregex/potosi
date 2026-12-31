import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COPY } from "@/lib/i18n/load";
import { addressEnds, mockBackend, type Locale } from "@/lib/potosi";
import { TESTNET_DEPLOYMENT, contractUrl } from "@/lib/potosi/soroban/deployment";
import { renderScreen, worldFor } from "@/tests/render";
import { AccountScreen } from "./account-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/account", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

afterEach(() => vi.restoreAllMocks());

const { ptsi, bond, desk } = TESTNET_DEPLOYMENT;
const TOKENS = [
  ["ptsi", "PTSI", ptsi],
  ["tbond", "TBOND", bond],
  ["tusdc", "TUSDC", desk!.usdc],
] as const;

async function show(mode: "testnet" | "mock", locale: Locale = "en") {
  const world = worldFor("normal");
  renderScreen(<AccountScreen />, { world, backend: mode === "mock" ? undefined : { ...mockBackend(world), mode, demo: null }, locale });
  return within(await screen.findByTestId("held-info"));
}

describe.each(["es", "en", "pt"] as const)("where the dollars of the account are, in %s", (locale) => {
  const t = COPY[locale].money;

  it("says on testnet the contract of PTSI, with a way to copy it and to look it up", async () => {
    const user = userEvent.setup();
    const written = vi.spyOn(navigator.clipboard, "writeText");
    const info = await show("testnet", locale);
    expect(screen.getByTestId("held-info").textContent).toContain(`${t.about} PTSI. ${t.aboutContract}`);
    expect(info.getByTestId("ptsi-contract").textContent).toBe(ptsi);
    const link = info.getByTestId("ptsi-explorer");
    expect(link.getAttribute("href")).toBe(contractUrl(ptsi));
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.textContent).toBe(t.explorer);
    const button = info.getByTestId("ptsi-copy");
    expect(button.textContent).toBe(t.copyContract);
    await user.click(button);
    await waitFor(() => expect(button.textContent).toBe(t.contractCopied));
    expect(written.mock.calls).toEqual([[ptsi]]);
  });

  it("shows no contract in the simulation, and says that there is none", async () => {
    const info = await show("mock", locale);
    expect(screen.getByTestId("held-info").textContent).toContain(`${t.about} PTSI. ${t.aboutSimulated}`);
    for (const id of ["ptsi-contract", "ptsi-copy", "ptsi-explorer"]) expect(info.queryByTestId(id)).toBeNull();
    expect(within(screen.getByTestId("tokens")).queryAllByRole("link")).toEqual([]);
    for (const [, , id] of TOKENS) expect(document.body.innerHTML).not.toContain(id);
  });

  it("has one line for each of the three tokens, each with its contract on testnet", async () => {
    await show("testnet", locale);
    const what = { ptsi: t.dollars, tbond: t.bond, tusdc: t.usdc };
    expect(screen.getByTestId("tokens").querySelectorAll("li")).toHaveLength(3);
    for (const [key, name, id] of TOKENS) {
      const line = screen.getByTestId(`token-${key}`);
      expect(line.querySelector("p")!.textContent).toBe(`${name} ${what[key]}`);
      const link = within(line).getByRole("link");
      expect(link.textContent).toBe(addressEnds(id));
      expect(link.getAttribute("href")).toBe(contractUrl(id));
    }
  });
});

it("says that the desk's USDC is ours and not Circle's", () => {
  expect(COPY.en.money.usdc).toContain("not Circle's");
});
