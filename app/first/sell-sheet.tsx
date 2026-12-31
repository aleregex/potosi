"use client";

import { useRef } from "react";
import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { LIVE_PARAMS, formatShare, isPotosiError, missingToSell, mostToSell, saleOf, sellBonds, type NoSale } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { AmountPaper, useHeld } from "./amount-paper";
import { useFigures } from "./figures";
import { First, Way } from "./first";
import type { Offer } from "./instead";
import { Line, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import type { StepName } from "./progress";
import { StepsAhead } from "./steps-ahead";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

export const missingSale = ({ account, statement, price }: Visit): NoSale | null => missingToSell(statement, account.position.state, price, account.withdrawable);

/** What helps with each of them. */
const HELPS: Record<NoSale, Offer> = { stopped: "again", bonds: "testBonds", price: "again", giveBack: "giveBack", halted: "again" };

/** Bonds back into dollars, from the account. What is deposited is withdrawn on the way. */
export function SellSheet() {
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
  const mayTakeTwo = most > statement.wallet;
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

  return (
    <Screen intro={<Title>{t.title}</Title>}>
      <AmountPaper
        first={
          off ? (
            <First lacks={lacks} text={t.cannot[lacks]}>
              <Way offers={[HELPS[lacks]]} visit={visit} />
            </First>
          ) : null
        }
        field={<AmountField id="sell-amount" label={t.amount} unit="bonds" input={input} hint={fill(statement.owed > 0n ? t.upToOwing : t.upTo, limits)} above={fill(t.above, limits)} off={off} />}
        lines={
          <>
            <Line label={t.value} testId="sell-value">
              {price.sellPrice === null ? "—" : fineMoney(price.sellPrice)}
            </Line>
            <Line label={fill(t.fee, { share: formatShare(LIVE_PARAMS.sellFeeBps, locale) })} testId="sell-fee">
              {money(sale.fee)}
            </Line>
            <Line label={t.receive} testId="sell-receive">
              {money(sale.out)}
            </Line>
          </>
        }
        before={off ? null : <StepsAhead steps={steps} reserve={mayTakeTwo} />}
        help={off ? null : t.happens}
        signatures={off ? 0 : steps.length}
        mayTakeTwo={mayTakeTwo}
        action={
          <ActionButton testId="sell-submit" replace look={off ? "off" : "primary"} disabled={off || sale.out === 0n} explain={(error, text) => (withdrew.current && !(isPotosiError(error) && error.errorName === "Unconfirmed") ? t.halfway : text)} doing={{ title: fill(copy.progress.doing.sell, { bonds: bonds(amount) }), steps }} action={(step) => hold(() => sell(step))}>
            {off ? copy.meta.sell : input.fault === "above" ? copy.amount.less : sale.out === 0n ? t.empty : fill(t.submit, { bonds: typed.bonds(amount) })}
          </ActionButton>
        }
      />
    </Screen>
  );
}
