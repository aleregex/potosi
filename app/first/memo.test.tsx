import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MEMO_MAX, MockClient, MockWorld, SCALE, TEST_WALLET_BONDS } from "@/lib/potosi";
import { goOn, renderScreen } from "@/tests/render";
import { AccountScreen } from "./account-screen";
import { MovementsScreen } from "./movements-screen";

vi.mock("next/navigation", () => ({ usePathname: () => "/account", useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const ME = "visitor-1";
const SHOP = "the-shop";
let world: MockWorld;

beforeEach(() => {
  vi.restoreAllMocks();
  window.sessionStorage.clear();
  window.localStorage.clear();
  world = new MockWorld();
  world.faucet(ME, TEST_WALLET_BONDS);
  world.execute(ME, { kind: "deposit", user: ME, amount: TEST_WALLET_BONDS });
  world.execute(ME, { kind: "mint", user: ME, amount: 300n * SCALE });
});

const show = (account = ME) => renderScreen(<AccountScreen />, { world, account, locale: "en" });
const inSheet = () => within(screen.getByTestId("sheet"));
const type = (id: string, value: string) => fireEvent.change(inSheet().getByTestId(id), { target: { value } });

/** From Home to the summary of dollars for the shop, with this written for oneself. */
async function toSummary(memo: string | null, amount = "25") {
  await userEvent.click(await screen.findByTestId("go-send"));
  await userEvent.click(await screen.findByTestId("send-address-way"));
  await inSheet().findByTestId("send-to");
  type("send-to", SHOP);
  if (memo !== null) type("send-memo", memo);
  await goOn("send");
  type("send-amount", amount);
  await goOn("send");
  await inSheet().findByTestId("send-submit");
}

describe("the memo of dollars that are sent", () => {
  it("is optional, as long as a text memo of Stellar at most, and says who sees it", async () => {
    show();
    await userEvent.click(await screen.findByTestId("go-send"));
    await userEvent.click(await screen.findByTestId("send-address-way"));
    const field = await inSheet().findByTestId<HTMLInputElement>("send-memo");
    expect([field.maxLength, field.required, field.value]).toEqual([MEMO_MAX, false, ""]);
    expect(inSheet().getByLabelText("Memo (optional)")).toBe(field);
    expect(document.getElementById(field.getAttribute("aria-describedby")!)!.textContent).toBe("Kept on your receipt and your activity. The receiver does not see it.");
  });

  it("is on the summary, on the receipt and in the activity, and nothing of it is in what is sent", async () => {
    const send = vi.spyOn(MockClient.prototype, "send");
    const submit = vi.spyOn(MockClient.prototype, "submit");
    show();
    await toSummary("  Rent for March ");
    expect(inSheet().getByTestId("send-memo-said").textContent).toBe("Rent for March");
    expect(inSheet().getByTestId("lines").textContent).toContain("MemoRent for March");
    await userEvent.click(inSheet().getByTestId("send-submit"));

    expect((await inSheet().findByTestId("receipt-memo")).textContent).toBe("Rent for March");
    expect(inSheet().getByTestId("receipt-amount").textContent).toBe("$25");
    // The call has who sends, who receives and how much, and no fourth thing.
    expect(send.mock.calls).toEqual([[ME, SHOP, 25n * SCALE]]);
    for (const [operation] of submit.mock.calls) expect(JSON.stringify(operation, (_, value) => (typeof value === "bigint" ? `${value}` : value))).not.toContain("Rent");
    // Nor does the list of the network have it: it is only in this browser.
    const [sent] = (await new MockClient(world, ME).activityOf(ME)).items;
    expect(sent).toMatchObject({ kind: "send", party: SHOP, amount: 25n * SCALE });
    expect(JSON.stringify(sent, (_, value) => (typeof value === "bigint" ? `${value}` : value))).not.toContain("Rent");

    await userEvent.click(inSheet().getByTestId("back-to-account"));
    const row = (await screen.findAllByTestId("operation"))[0];
    expect([row.dataset.kind, within(row).getByTestId("operation-memo").textContent]).toEqual(["send", "Rent for March"]);
    // The older ones have none.
    expect(screen.getAllByTestId("operation-memo")).toHaveLength(1);
    // The receipt that the row opens has it again.
    await userEvent.click(within(row).getByRole("button"));
    expect((await inSheet().findByTestId("receipt-memo")).textContent).toBe("Rent for March");
  });

  it("is in the full list of the activity too", async () => {
    const first = show();
    await toSummary("Lunch");
    await userEvent.click(inSheet().getByTestId("send-submit"));
    await inSheet().findByTestId("receipt-memo");
    first.unmount();
    renderScreen(<MovementsScreen />, { world, account: ME, locale: "en" });
    const row = (await screen.findAllByTestId("operation"))[0];
    expect(within(row).getByTestId("operation-memo").textContent).toBe("Lunch");
  });

  it("is not shown to whoever receives the dollars, nor to another account of this browser", async () => {
    const first = show();
    await toSummary("Rent for March");
    await userEvent.click(inSheet().getByTestId("send-submit"));
    await inSheet().findByTestId("receipt-memo");
    first.unmount();
    show(SHOP);
    const row = (await screen.findAllByTestId("operation"))[0];
    expect(row.dataset.kind).toBe("receive");
    expect(screen.queryByTestId("operation-memo")).toBeNull();
    await userEvent.click(within(row).getByRole("button"));
    await inSheet().findByTestId("receipt-amount");
    expect(inSheet().queryByTestId("receipt-memo")).toBeNull();
    expect(document.body.textContent).not.toContain("Rent for March");
  });

  it("leaves no line anywhere when nothing was written, or only spaces", async () => {
    show();
    await toSummary("   ");
    expect(inSheet().queryByTestId("send-memo-said")).toBeNull();
    await userEvent.click(inSheet().getByTestId("send-submit"));
    await inSheet().findByTestId("receipt-amount");
    expect(inSheet().queryByTestId("receipt-memo")).toBeNull();
    await userEvent.click(inSheet().getByTestId("back-to-account"));
    await waitFor(() => expect(screen.getAllByTestId("operation")[0].dataset.kind).toBe("send"));
    expect(screen.queryByTestId("operation-memo")).toBeNull();
    expect(window.sessionStorage.getItem("potosi.memos")).toBeNull();
  });

  it("does not wait in the form of the next dollars", async () => {
    show();
    await toSummary("Rent for March");
    await userEvent.click(inSheet().getByTestId("send-submit"));
    await inSheet().findByTestId("receipt-memo");
    await userEvent.click(inSheet().getByTestId("back-to-account"));
    await userEvent.click(screen.getByTestId("go-send"));
    await userEvent.click(await screen.findByTestId("send-address-way"));
    expect((await inSheet().findByTestId<HTMLInputElement>("send-memo")).value).toBe("");
    expect(inSheet().getByTestId<HTMLInputElement>("send-to").value).toBe("");
  });
});
