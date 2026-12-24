import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Home from "./page";

describe("Home page", () => {
  it("shows three steps and an example of the money after the second one", () => {
    render(<Home />);
    expect(screen.getAllByTestId("home-step")).toHaveLength(3);
    expect(screen.getByTestId("money-locked").textContent).toBe("1,000.00");
    expect(screen.getByTestId("money-dollars").textContent).toBe("500.00");
    expect(screen.getByText("Your bonds stay locked. You hold dollars you can spend today.")).toBeTruthy();
    expect(screen.queryByTestId("money-move")).toBeNull();
  });
});
