"use client";

import { useRef } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { LIVE_PARAMS, capabilitiesOf, formatShare, isPotosiError, missingToSell, mostToSell, saleOf, sellBonds, type NoSale } from "@/lib/potosi";
import { AmountField, useAmount } from "./amount-field";
import { ExchangeScreen } from "./exchange-screen";
import { useFigures } from "./figures";
import { OperationSteps, useHeld } from "./operation-steps";
import { Line, Waiting } from "./parts";
import { PendingGate } from "./pending";
import type { StepName } from "./progress";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

export const missingSale = ({ account, statement, price }: Visit): NoSale | null => missingToSell(statement, account.position.state, price, account.withdrawable);

/** Bonds back into dollars, from the account. What is deposited is withdrawn on the way. On mainnet the vault does not buy them: those in the wallet are sold for USDC. */
export function SellSheet() {
  return capabilitiesOf(usePotosi().mode).sales ? <VaultSale /> : <ExchangeScreen kind="sell_bond" />;
}

function VaultSale() {
  const { shown, sending, hold } = useHeld(useVisit());
  if (shown === null) return <Waiting />;
  const lacks = sending ? null : missingSale(shown);
  return (
    <PendingGate visit={shown}>
      <SellForm key={lacks === null ? "ready" : "waiting"} visit={shown} hold={hold} lacks={lacks} />
    </PendingGate>
  );
}

function SellForm({ visit, hold, lacks }: { visit: Visit; hold: ReturnType<typeof useHeld>["hold"]; lacks: NoSale | null }) {
  const { copy, locale } = useCopy();
  const { money, fineMoney, bonds, typed } = useFigures();
  const { client, account, statement, price } = visit;
  const send = useSend(visit);
  // Whether the bonds already left Potosí for the wallet: a failure after that did move something.
  const withdrew = useRef(false);
  const t = copy.sell;
  const off = lacks !== null;
  const most = off ? 0n : mostToSell(statement, account.withdrawable);
  const input = useAmount(null, most);
  const { amount } = input;
  const sale = saleOf(amount, price.sellPrice ?? 0n);
  // What is deposited is withdrawn first.
  const steps: StepName[] = (amount === 0n ? 1n : amount) > statement.wallet ? ["withdraw", "sell"] : ["sell"];
  // With no bonds the usual line says it.
  const why = lacks === null || lacks === "bonds" ? null : t.cannot[lacks];
  const limits = { bonds: typed.bonds(most), owed: money(statement.owed) };

  async function sell(step: (at: StepName) => void): Promise<string> {
    withdrew.current = false;
    let last: "withdraw" | "sell" | null = null;
    return send({ kind: "sell", amount }, (sending) =>
      sellBonds(client, account.address, amount, (next) => {
        withdrew.current = last === "withdraw";
        last = next;
        if (next === "sell") sending();
        step(next);
      }),
    );
  }

  const receive = (
    <Line label={t.receive} testId="sell-receive">
      {money(sale.out)}
    </Line>
  );
  return (
    <OperationSteps
      name="sell"
      questions={[
        {
          title: t.title,
          field: <AmountField id="sell-amount" label={t.amount} unit="bonds" input={input} hint={why ?? fill(statement.owed > 0n ? t.upToOwing : t.upTo, limits)} above={why ?? fill(t.above, limits)} />,
          result: receive,
          ready: !off && sale.out > 0n,
          cannot: off ? undefined : input.fault === "above" ? copy.amount.less : t.empty,
        },
      ]}
      main={{ label: t.receive, value: money(sale.out), testId: "sell-receive" }}
      summary={
        <>
          <Line label={t.you} testId="sell-bonds">
            {typed.bonds(amount)}
          </Line>
          <Line label={t.value} testId="sell-value">
            {price.sellPrice === null ? "—" : fineMoney(price.sellPrice)}
          </Line>
          <Line label={fill(t.fee, { share: formatShare(LIVE_PARAMS.sellFeeBps, locale) })} testId="sell-fee">
            {money(sale.fee)}
          </Line>
        </>
      }
      note={t.happens}
      explain={(error, text) => (withdrew.current && !(isPotosiError(error) && error.errorName === "Unconfirmed") ? t.halfway : text)}
      doing={{ title: fill(copy.progress.doing.sell, { bonds: bonds(amount) }), steps }}
      action={(step) => hold(() => sell(step))}
    />
  );
}
