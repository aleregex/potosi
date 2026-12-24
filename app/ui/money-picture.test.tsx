import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Money, Move } from "@/lib/potosi";
import { units } from "@/tests/render";
import { MoneyPicture } from "./money-picture";

const money = (bond: number, ptsi: number, collateral: number, debt: number, paidOut = 0): Money => ({
  bond: units(bond),
  ptsi: units(ptsi),
  collateral: units(collateral),
  debt: units(debt),
  paidOut: units(paidOut),
});

const text = (id: string) => screen.getByTestId(id).textContent;

describe("MoneyPicture", () => {
  it("labels the boxes and shows every number with 2 decimals", () => {
    render(<MoneyPicture money={money(0, 500, 1_000, 500)} />);
    for (const label of ["Your wallet", "Your bonds", "Dollars you have", "The vault", "Locked as collateral", "Dollars you owe"]) {
      expect(screen.getByText(label, { exact: true })).toBeTruthy();
    }
    expect(text("money-bonds")).toBe("0.00");
    expect(text("money-dollars")).toBe("500.00");
    expect(text("money-locked")).toBe("1,000.00");
    expect(text("money-owed")).toBe("500.00");
    expect(screen.queryByTestId("money-move")).toBeNull();
  });

  it("highlights only the changed numbers and keeps the old value struck through", () => {
    const { container } = render(<MoneyPicture money={money(0, 500, 1_000, 500)} before={money(0, 0, 1_000, 0)} />);
    expect(screen.getByTestId("money-dollars").getAttribute("data-changed")).toBe("true");
    expect(screen.getByTestId("money-dollars").className).toContain("text-accent");
    expect(screen.getByTestId("money-locked").getAttribute("data-changed")).toBeNull();
    expect([...container.querySelectorAll("del")].map((node) => node.textContent)).toEqual(["was 0.00", "was 0.00"]);
  });

  it("shows the paid out box only when something was paid", () => {
    const { rerender } = render(<MoneyPicture money={money(0, 500, 1_000, 500)} />);
    expect(screen.queryByTestId("money-paid-box")).toBeNull();
    rerender(<MoneyPicture money={money(0, 500, 1_000, 600, 100)} />);
    expect(text("money-paid")).toBe("100.00");
  });

  it("labels each movement with its amount and describes it in words", () => {
    const moves: Move[] = [
      { lane: "vault", forward: true, amount: units(500), unit: "PTSI" },
      { lane: "vault", forward: false, amount: units(891), unit: "bonds" },
    ];
    render(<MoneyPicture money={money(891, 0, 109, 100, 100)} moves={moves} />);
    const [out, back] = screen.getAllByTestId("money-move");
    expect(out.textContent).toContain("500.00 PTSI");
    expect(out.textContent).toContain("→");
    expect(back.textContent).toContain("←");
    expect(screen.getByTestId("money-picture").querySelector("figcaption")?.textContent).toContain(
      "Just moved: 500.00 PTSI from your wallet to the vault, and 891.00 bonds from the vault to your wallet.",
    );
  });

  it("stacks on a phone and sits in a row on wider screens", () => {
    render(<MoneyPicture money={money(0, 0, 0, 0)} />);
    const row = screen.getByTestId("money-picture").firstElementChild!;
    expect(row.className).toContain("flex-col");
    expect(row.className).toContain("md:flex-row");
  });

  it("waits quietly when nothing was read yet", () => {
    render(<MoneyPicture money={null} />);
    expect(screen.getByTestId("money-picture").getAttribute("aria-busy")).toBe("true");
    expect(text("money-bonds")).toBe("…");
  });
});
