import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Stepper } from "./stepper";

const NAMES = ["Lock", "Get dollars", "Sunday", "Pay", "Return"];
const items = () => screen.getAllByRole("listitem");

describe("Stepper", () => {
  it("names all five steps and marks the current one", () => {
    render(<Stepper names={NAMES} current={2} done={2} />);
    expect(items()).toHaveLength(5);
    for (const name of NAMES) expect(screen.getByText(name, { exact: true })).toBeTruthy();
    expect(items().map((item) => item.getAttribute("aria-current"))).toEqual([null, null, "step", null, null]);
  });

  it("puts a check mark on finished steps only", () => {
    render(<Stepper names={NAMES} current={2} done={2} />);
    expect(items().map((item) => item.querySelector("svg") !== null)).toEqual([true, true, false, false, false]);
    expect(items()[0].textContent).toContain("done");
  });

  it("keeps only the current name visible on a phone", () => {
    render(<Stepper names={NAMES} current={1} done={2} />);
    expect(screen.getByText("Get dollars").className).not.toContain("sr-only");
    expect(screen.getByText("Lock").className).toContain("sr-only sm:not-sr-only");
  });
});
