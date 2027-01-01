import type { RampQuoteRejection } from "@pollar/core";
import { PollarApiError } from "@pollar/core";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { keepPayee, keptPayee } from "@/lib/cash-payee";
import type { Locale } from "@/lib/i18n";
import { ADDRESS, FIELDS, PAYEE, fakeRamps, orderAt, quoteFor } from "@/tests/pollar-ramps";
import { renderScreen } from "@/tests/render";
import { CashFlow } from "./cash-flow";
import type { Side } from "./head";
import type { Ramps } from "./ramp";

vi.mock("next/navigation", () => ({ usePathname: () => "/cash", useRouter: () => ({ push: () => {}, replace: () => {} }) }));
const handed = vi.hoisted(() => vi.fn<(task: unknown) => void>());
vi.mock("./pollar-window", () => ({ default: ({ task, onOver }: { task: unknown; onOver: (finished: boolean) => void }) => { handed(task); return <button onClick={() => onOver(true)}>over</button>; } }));

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

const route = { fiat: { currency: "BOB", country: "BO", rail: "QR" }, asset: { chain: "STELLAR", code: "USDC", identifier: "G" } } as never;

function open(side: Side, ramps = fakeRamps(), { usdc = 52_027_421n, locale = "en", orderId }: { usdc?: bigint; locale?: Locale; orderId?: string } = {}) {
  const client = ramps.client as unknown as Ramps;
  const shown = renderScreen(<CashFlow client={client} apiKey="pub_mainnet_example" side={side} address={ADDRESS} route={route} usdc={usdc} orders={[]} orderId={orderId} onMoved={() => {}} />, { locale });
  return { ...shown, ...ramps };
}

const typeAmount = async (amount: string) => {
  await userEvent.type(screen.getByTestId("cash-amount"), amount);
  await screen.findByTestId("cash-price");
};
const next = () => userEvent.click(screen.getByTestId("cash-next"));
const press = (id: string) => userEvent.click(screen.getByTestId(id));

async function fill(payee = PAYEE) {
  for (const key of ["bankAccount", "firstName", "lastName", "accountHolderDocument"] as const) await userEvent.type(screen.getByTestId(`payee-${key}`), payee[key]);
  await userEvent.type(screen.getByTestId("payee-bankCode"), "nacional");
  await userEvent.click(screen.getByRole("option", { name: "Banco Nacional de Bolivia S.A." }));
  await userEvent.selectOptions(screen.getByTestId("payee-documentType"), payee.documentType);
}

describe("paying bolivianos for USDC", () => {
  it("goes from the amount to the price, the QR, the way and what arrived", async () => {
    const { move, client } = open("buy");
    const quoted = vi.spyOn(client, "quoteRamp");
    await typeAmount("50");
    expect(quoted).toHaveBeenLastCalledWith(expect.objectContaining({ direction: "ONRAMP", amount: { value: "50", denomination: "in" } }));
    expect(screen.getByTestId("cash-receives").textContent).toBe("4.163197 USDC");
    expect(screen.getByTestId("cash-free")).toBeTruthy();
    await next();
    expect(screen.getByTestId("cash-gives").textContent).toBe("50 BOB");
    await press("cash-confirm");
    const code = await screen.findByTestId<HTMLImageElement>("order-qr");
    expect([code.alt, code.src.startsWith("data:image/svg+xml")]).toEqual(["QR to pay 50 BOB", true]);
    expect(screen.getByTestId("order-left").textContent).toMatch(/1[45] min/);
    const stages = () => within(screen.getByTestId("order-stages")).getAllByRole("listitem").map((one) => one.dataset.state);
    expect(stages()).toEqual(["now", "next", "next"]);
    act(() => void move("order-1"));
    expect((await screen.findByTestId("order-waits")).textContent).toContain("Your USDC is on its way.");
    expect(stages()).toEqual(["done", "done", "now"]);
    act(() => void move("order-1"));
    expect((await screen.findByTestId("order-received")).textContent).toMatch(/^4\.163197\sUSDC$/);
    expect(within(screen.getByTestId("order-hashes")).getAllByRole("link").length).toBe(2);
  });

  it("asks Pollar about the payment when the visitor says that it was made", async () => {
    const { client, move } = open("buy", fakeRamps({ orders: [orderAt("ONRAMP", "pay")] }), { orderId: "order-1" });
    const check = vi.spyOn(client, "checkRampOrder").mockImplementation(async (id) => move(id));
    await userEvent.click(await screen.findByTestId("order-paid"));
    await screen.findByTestId("order-waits");
    expect(check).toHaveBeenCalledWith("order-1");
  });

  it("takes bolivianos with two decimals, and says nothing of fees that the visitor pays", async () => {
    const ramps = fakeRamps();
    vi.spyOn(ramps.client, "quoteRamp").mockImplementation(async (request) => ({ quotes: [quoteFor(request, { payer: "END_USER" })], rejected: [] }));
    open("buy", ramps);
    await userEvent.type(screen.getByTestId("cash-amount"), "50.123");
    expect(screen.getByTestId("cash-amount-problem").textContent).toContain("two decimals");
    expect(screen.getByTestId("cash-next").hasAttribute("disabled")).toBe(true);
    await userEvent.type(screen.getByTestId("cash-amount"), "{backspace}");
    await screen.findByTestId("cash-price");
    expect(screen.queryByTestId("cash-free")).toBeNull();
  });

  it("cancels an order only after a second press", async () => {
    const { client } = open("buy", fakeRamps({ orders: [orderAt("ONRAMP", "pay")] }), { orderId: "order-1" });
    const cancelled = vi.spyOn(client, "cancelRampOrder");
    await userEvent.click(await screen.findByTestId("order-cancel"));
    expect(cancelled).not.toHaveBeenCalled();
    await press("order-cancel-sure");
    expect(cancelled).toHaveBeenCalledWith("order-1");
  });
});

describe("sending USDC to a bank", () => {
  it("goes from the amount to the bank, a last look, each signature and the end, and no bank detail is said anywhere", async () => {
    const said = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level));
    const asked = vi.spyOn(globalThis, "fetch");
    const ramps = fakeRamps();
    const ordered = vi.spyOn(ramps.client, "createRampOrder");
    const signed = vi.spyOn(ramps.client, "signTx");
    const { move } = open("sell", ramps);
    await typeAmount("1");
    expect(screen.getByTestId("cash-receives").textContent).toBe("11.95 BOB");
    await next();
    expect(screen.getByTestId("payee-next").hasAttribute("disabled")).toBe(true);
    await fill();
    await press("payee-next");
    for (const part of [PAYEE.bankAccount, "Banco Nacional de Bolivia S.A.", "Juana", "National ID"]) expect(screen.getByTestId("review-payee").textContent).toContain(part);
    await press("cash-confirm");
    expect(ordered).toHaveBeenCalledWith({ quoteId: expect.any(String), payee: PAYEE });
    // Two signatures, each with a press of its own.
    expect((await screen.findByTestId("order-signature")).textContent).toBe("Signature 1 of 2");
    expect(signed).not.toHaveBeenCalled();
    await press("order-authorize");
    await waitFor(() => expect(screen.getByTestId("order-signature").textContent).toBe("Signature 2 of 2"));
    expect(signed).toHaveBeenCalledOnce();
    await press("order-authorize");
    expect((await screen.findByTestId("order-waits")).textContent).toContain("Your BOB are on their way.");
    act(() => void move("order-1"));
    act(() => void move("order-1"));
    expect((await screen.findByTestId("order-received")).textContent).toMatch(/^11\.95\sBOB$/);
    // Nothing was asked to be remembered.
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(PAYEE.bankAccount);
    const everything = JSON.stringify([...said.map(({ mock }) => mock.calls), asked.mock.calls.map(String), window.location.href]);
    for (const value of [PAYEE.bankAccount, PAYEE.accountHolderDocument, PAYEE.firstName, PAYEE.lastName]) expect(everything).not.toContain(value);
  });

  it("puts in all there is, as far as it can be moved, and no more", async () => {
    const { client } = open("sell");
    const quoted = vi.spyOn(client, "quoteRamp");
    await press("cash-amount-max");
    await screen.findByTestId("cash-price");
    expect(quoted.mock.lastCall?.[0].amount.value).toBe("5.202742");
    await userEvent.clear(screen.getByTestId("cash-amount"));
    await userEvent.type(screen.getByTestId("cash-amount"), "6");
    expect(screen.getByTestId("cash-amount-problem").textContent).toContain("You have 5.2027421 USDC");
  });

  it("names the fields in the page's language, and says which one is wrong", async () => {
    open("sell", fakeRamps(), { locale: "es" });
    await typeAmount("1");
    await next();
    for (const name of ["Número de cuenta", "Banco", "Nombres del titular", "Apellidos del titular", "Tipo de documento", "Número de documento"]) expect(screen.getByLabelText(name)).toBeTruthy();
    expect(screen.getByRole("option", { name: "Carnet de identidad" })).toBeTruthy();
    await userEvent.type(screen.getByTestId("payee-bankAccount"), "12-34");
    await userEvent.tab();
    expect(screen.getByRole("alert").textContent).toContain("Solo los números");
  });

  it("keeps Pollar's name for a field that the app does not know", async () => {
    const ramps = fakeRamps();
    vi.spyOn(ramps.client, "quoteRamp").mockImplementation(async (request) => {
      const quote = quoteFor(request);
      quote.legs[1].requiredFields = [...FIELDS, { key: "branch", label: "Branch", type: "text", optional: true }] as never;
      return { quotes: [quote], rejected: [] };
    });
    open("sell", ramps);
    await typeAmount("1");
    await next();
    expect(screen.getByLabelText("Branch (optional)")).toBeTruthy();
  });

  it("remembers the bank only where it is asked to, goes straight to the last look with it, and forgets it", async () => {
    const first = open("sell");
    await typeAmount("1");
    await next();
    expect(screen.getByTestId<HTMLInputElement>("payee-remember").checked).toBe(false);
    await fill();
    await press("payee-remember");
    // Not before the order is made.
    expect(keptPayee(ADDRESS)).toBeNull();
    await press("payee-next");
    await press("cash-confirm");
    await screen.findByTestId("order-progress");
    expect(keptPayee(ADDRESS)).toEqual(PAYEE);
    first.unmount();
    open("sell");
    await typeAmount("1");
    await next();
    expect(screen.getByTestId("review-payee").textContent).toContain(PAYEE.bankAccount);
    await press("payee-forget");
    expect(keptPayee(ADDRESS)).toBeNull();
    expect(screen.getByTestId<HTMLInputElement>("payee-bankAccount").value).toBe("");
  });

  it("forgets at the moment that the mark is taken off", async () => {
    keepPayee(ADDRESS, PAYEE);
    open("sell");
    await typeAmount("1");
    await next();
    await press("payee-change");
    await press("payee-remember");
    expect(keptPayee(ADDRESS)).toBeNull();
  });

  it("says that a signature was refused, and asks for it again", async () => {
    open("sell", fakeRamps({ orders: [orderAt("OFFRAMP", "approve")], signTx: async () => ({ status: "error" }) }), { orderId: "order-1" });
    await userEvent.click(await screen.findByTestId("order-authorize"));
    expect((await screen.findByTestId("order-problem")).textContent).toContain("It was not signed");
    expect(screen.getByTestId("order-signature").textContent).toBe("Signature 1 of 2");
  });
});

describe("what can go wrong", () => {
  it("shows the new price where the one on screen ended, and orders nothing until it is confirmed", async () => {
    const ramps = fakeRamps();
    const ordered = vi.spyOn(ramps.client, "createRampOrder").mockRejectedValueOnce(new PollarApiError("SDK_RAMPS_QUOTE_EXPIRED"));
    open("buy", ramps);
    await typeAmount("50");
    await next();
    await press("cash-confirm");
    expect((await screen.findByTestId("cash-said")).textContent).toContain("This is the one now");
    expect(screen.queryByTestId("order-progress")).toBeNull();
    await press("cash-confirm");
    await screen.findByTestId("order-progress");
    expect(ordered.mock.calls[0][0].quoteId).not.toBe(ordered.mock.calls[1][0].quoteId);
  });

  it("goes back to the bank details when they are refused, without repeating what Pollar said of them", async () => {
    keepPayee(ADDRESS, PAYEE);
    const ramps = fakeRamps();
    vi.spyOn(ramps.client, "createRampOrder").mockRejectedValueOnce(new PollarApiError("VALIDATION_ERROR", { message: `bad ${PAYEE.bankAccount}` }));
    open("sell", ramps);
    await typeAmount("1");
    await next();
    await press("cash-confirm");
    await screen.findByTestId("cash-payee");
    expect(screen.getByTestId("cash-said").textContent).toContain("did not accept these details");
    expect(document.body.textContent).not.toContain("bad ");
  });

  it("opens Pollar's window for a check that only it does, and asks for the price again after", async () => {
    const requirement = { corridorId: "c", position: 1, completed: 0, total: 1, type: "KYC", optionId: "k", status: "none" };
    const ramps = fakeRamps({ rejected: [{ legs: [], failure: { code: "SDK_RAMPS_KYC_REQUIRED", resolutionAction: "complete_kyc", resolutionOwner: "END_USER" }, requirement } as unknown as RampQuoteRejection] });
    const quoted = vi.spyOn(ramps.client, "quoteRamp");
    open("buy", ramps);
    await userEvent.type(screen.getByTestId("cash-amount"), "50");
    await userEvent.click(await screen.findByTestId("cash-no-route-go"));
    await userEvent.click(await screen.findByRole("button", { name: "over" }));
    expect(handed).toHaveBeenCalledWith({ kind: "verify", requirement });
    await waitFor(() => expect(quoted).toHaveBeenCalledTimes(2));
  });
});
