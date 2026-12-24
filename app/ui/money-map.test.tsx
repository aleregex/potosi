import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Money, Move } from "@/lib/potosi";
import { units } from "@/tests/render";
import { MoneyMap } from "./money-map";

const money = (bond: number, ptsi: number, collateral: number, debt: number, paidOut = 0): Money => ({
  bond: units(bond),
  ptsi: units(ptsi),
  collateral: units(collateral),
  debt: units(debt),
  paidOut: units(paidOut),
});

const text = (id: string) => screen.getByTestId(id).textContent;

describe("MoneyMap", () => {
  it("labels the zones and shows every number with 2 decimals", () => {
    render(<MoneyMap money={money(0, 500, 1_000, 500)} />);
    // The wallet is on both sides of the vault: bonds on the left, dollars on the right.
    expect(screen.getAllByText("Your wallet", { exact: true })).toHaveLength(2);
    for (const label of ["Your bonds", "Dollars you have", "The vault", "Locked as collateral", "Dollars you owe"]) {
      expect(screen.getByText(label, { exact: true })).toBeTruthy();
    }
    expect(text("money-bonds")).toBe("0.00");
    expect(text("money-dollars")).toBe("500.00");
    expect(text("money-locked")).toBe("1,000.00");
    expect(text("money-owed")).toBe("500.00");
    expect(screen.queryByTestId("money-move")).toBeNull();
  });

  it("highlights only the changed numbers and keeps the old value struck through", () => {
    const { container } = render(<MoneyMap money={money(0, 500, 1_000, 500)} before={money(0, 0, 1_000, 0)} />);
    expect(screen.getByTestId("money-dollars").getAttribute("data-changed")).toBe("true");
    expect(screen.getByTestId("money-dollars").className).toContain("text-accent");
    expect(screen.getByTestId("money-locked").getAttribute("data-changed")).toBeNull();
    expect([...container.querySelectorAll("del")].map((node) => node.textContent)).toEqual(["was 0.00", "was 0.00"]);
  });

  it("shows the paid out box only when something was paid", () => {
    const { rerender } = render(<MoneyMap money={money(0, 500, 1_000, 500)} />);
    expect(screen.queryByTestId("money-paid-box")).toBeNull();
    rerender(<MoneyMap money={money(0, 500, 1_000, 600, 100)} />);
    expect(text("money-paid")).toBe("100.00");
  });

  it("labels each movement with its amount and describes it in words", () => {
    const moves: Move[] = [
      { lane: "vault", forward: true, amount: units(500), unit: "PTSI" },
      { lane: "vault", forward: false, amount: units(891), unit: "bonds" },
    ];
    render(<MoneyMap money={money(891, 0, 109, 100, 100)} moves={moves} />);
    // Bonds move on the left of the vault, dollars on its right. Here both go left.
    const [back, out] = screen.getAllByTestId("money-move");
    expect(out.textContent).toContain("500.00 PTSI");
    expect(out.getAttribute("data-way")).toBe("left");
    expect(back.textContent).toContain("891.00 bonds");
    expect(back.getAttribute("data-way")).toBe("left");
    expect(screen.getByTestId("money-picture").querySelector("figcaption")?.textContent).toContain(
      "Just moved: 500.00 PTSI from your wallet to the vault, and 891.00 bonds from the vault to your wallet.",
    );
  });

  it("stacks on a phone and sits in a row on wider screens", () => {
    render(<MoneyMap money={money(0, 0, 0, 0)} />);
    const row = screen.getByTestId("money-picture").firstElementChild!;
    expect(row.className).toContain("flex-col");
    expect(row.className).toContain("md:flex-row");
  });

  const price = { mintPrice: 10_850_000n, maxLtvBps: 9_000 };

  it("fills the vault with what is owed and marks the limit and the close line", () => {
    render(<MoneyMap money={money(0, 500, 1_000, 500)} price={price} />);
    expect(screen.getByRole("meter").getAttribute("aria-valuenow")).toBe("46");
    expect(text("limit-percent")).toBe("90%");
    expect(screen.getByTestId("limit-card").textContent).toContain("Close line 92%");
    expect(screen.getByTestId("money-picture").querySelector("figcaption")?.textContent).toContain(
      "Today's limit is 90% of what the locked bonds are worth, and the close line is 92%.",
    );
  });

  it("shows an outlined vault when nothing is locked", () => {
    render(<MoneyMap money={money(1_000, 0, 0, 0)} price={price} />);
    expect(screen.getByText("Nothing locked yet")).toBeTruthy();
    expect(screen.queryByRole("meter")).toBeNull();
  });

  it("sends the payment out of the vault towards the right", () => {
    render(<MoneyMap money={money(0, 500, 1_000, 600, 100)} moves={[{ lane: "payee", forward: true, amount: units(100), unit: "PTSI" }]} />);
    expect(screen.getByTestId("money-move").getAttribute("data-way")).toBe("right");
    expect(text("money-move")).toBe("100.00 PTSI");
  });

  it("lets the pieces cross without writing the amounts when asked to be quiet", () => {
    render(<MoneyMap quiet money={money(0, 0, 1_000, 0)} moves={[{ lane: "vault", forward: true, amount: units(1_000), unit: "bonds" }]} />);
    expect(screen.queryByTestId("money-move")).toBeNull();
  });

  it("waits quietly when nothing was read yet", () => {
    render(<MoneyMap money={null} />);
    expect(screen.getByTestId("money-picture").getAttribute("aria-busy")).toBe("true");
    expect(text("money-bonds")).toBe("…");
  });
});
