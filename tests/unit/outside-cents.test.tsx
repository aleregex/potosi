/** Finding 7 of the outside review by dexalien (issue 1): a loan of 0.0000001 was allowed, and the account said that it owed $0.00. */
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BondsScreen } from "@/app/first/bonds-screen";
import { GetScreen } from "@/app/first/get-screen";
import { GiveBackScreen } from "@/app/first/give-back-screen";
import { LoanScreen } from "@/app/first/loan-screen";
import { fill } from "@/lib/i18n";
import { COPY } from "@/lib/i18n/load";
import { MockWorld, SCALE, TEST_WALLET_BONDS, formatMoney, type Locale } from "@/lib/potosi";
import { renderScreen } from "@/tests/render";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const ME = "visitor-1";
let world: MockWorld;
beforeEach(() => {
  world = new MockWorld();
  world.faucet(ME, TEST_WALLET_BONDS);
});
const show = (ui: React.ReactElement, locale: Locale) => renderScreen(ui, { world, account: ME, locale });
const text = async (id: string) => (await screen.findByTestId(id)).textContent;

describe("outside review: the smallest loan", () => {
  it.each([
    ["en", "0.0000001", "0.0099999", "0.01", "The least you can borrow is $0.01.", "Type a larger amount"],
    ["es", "0,0000001", "0,0099999", "0,01", "Lo mínimo que puedes pedir es $0,01.", "Escribe una cantidad mayor"],
    ["pt", "0,0000001", "0,0099999", "0,01", "O mínimo que você pode pedir é $0,01.", "Digite uma quantidade maior"],
  ] as const)("is one cent on the screen, in %s", async (locale, unit, under, cent, problem, button) => {
    show(<GetScreen />, locale);
    const field = await screen.findByTestId<HTMLInputElement>("get-amount");
    for (const value of [unit, under]) {
      fireEvent.change(field, { target: { value } });
      expect(await text("get-amount-problem")).toBe(problem);
      expect(await text("get-submit")).toBe(button);
      expect(screen.getByTestId("get-submit").getAttribute("aria-disabled")).toBe("true");
      // What was typed stays, and is not turned into another amount.
      expect(field.value).toBe(value);
    }
    fireEvent.change(field, { target: { value: cent } });
    expect(screen.queryByTestId("get-amount-problem")).toBeNull();
    expect(screen.getByTestId("get-submit").getAttribute("aria-disabled")).not.toBe("true");
  });

  it("asks for an amount, and not for a larger one, while there is none", async () => {
    show(<GetScreen />, "en");
    const field = await screen.findByTestId("get-amount");
    for (const value of ["", "0"]) {
      fireEvent.change(field, { target: { value } });
      expect(screen.queryByTestId("get-amount-problem")).toBeNull();
      expect(await text("get-submit")).toBe("Type an amount");
    }
  });
});

describe("outside review: a debt under a cent", () => {
  beforeEach(() => {
    world.execute(ME, { kind: "deposit", user: ME, amount: TEST_WALLET_BONDS });
    world.execute(ME, { kind: "mint", user: ME, amount: 1n });
  });

  it.each([["en", "less than $0.01"], ["es", "menos de $0,01"], ["pt", "menos de $0,01"]] as const)("is not shown as nothing in the places that say it, in %s", async (locale, said) => {
    const loan = show(<LoanScreen />, locale);
    expect(await text("owed")).toBe(fill(COPY[locale].loan.owed, { owed: said }));
    loan.unmount();
    show(<BondsScreen />, locale);
    expect(await text("owed")).toBe(fill(COPY[locale].bonds.owing, { owed: said }));
  });

  it("is not shown as nothing where it is given back", async () => {
    show(<GiveBackScreen />, "en");
    expect(await text("give-back-amount-hint")).toBe("You owe less than $0.01 and have less than $0.01 in your wallet.");
    // All of it goes back, so what is left is really nothing.
    expect(await text("give-back-left")).toBe("$0.00");
  });
});

it("outside review: money under the last decimal shown says so, and nothing else changes", () => {
  expect(formatMoney(0n, "en")).toBe("$0.00");
  expect(formatMoney(1n, "en")).toBe("less than $0.01");
  expect(formatMoney(SCALE / 100n - 1n, "es")).toBe("menos de $0,01");
  expect(formatMoney(SCALE / 100n, "es")).toBe("$0,01");
  expect(formatMoney(999n, "pt", 4)).toBe("menos de $0,0001");
  expect(formatMoney(1_000n, "en", 4)).toBe("$0.0001");
  expect(formatMoney(-3n * SCALE, "en")).toBe("-$3.00");
});
