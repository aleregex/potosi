import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { SpendWithoutSelling } from "@/examples/spend-without-selling";
import { SCALE } from "@/lib/potosi";
import { testnetBackend } from "@/lib/potosi/soroban";

it("locks bonds and pays with new dollars, on testnet", async () => {
  const backend = testnetBackend({ sponsorUrl: null });
  const holder = await backend.enter(20n * SCALE);
  const client = backend.client(holder);
  const to = backend.payee.story;
  const before = await client.balances(to);

  render(<SpendWithoutSelling client={client} to={to} bonds={10n * SCALE} dollars={5n * SCALE} />);
  fireEvent.click(screen.getByRole("button", { name: "Spend without selling" }));
  const paid = await screen.findByText(/^Paid: [0-9a-f]{64}$/, undefined, { timeout: 120_000 });
  process.stdout.write(`${paid.textContent} https://stellar.expert/explorer/testnet/tx/${paid.textContent!.slice(6)}\n`);

  expect(await client.position(holder)).toMatchObject({ collateral: 10n * SCALE, debt: 5n * SCALE });
  // Others may pay the same account meanwhile, so it holds at least this much more.
  expect((await client.balances(to)).ptsi).toBeGreaterThanOrEqual(before.ptsi + 5n * SCALE);
});
