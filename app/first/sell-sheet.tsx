"use client";

import { useRef, useState } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { ACTION_PATH } from "@/app/ui/frame";
import { fill } from "@/lib/i18n";
import { LIVE_PARAMS, formatShare, isPotosiError, missingToSell, mostToSell, saleOf, sellBonds, type NoSale } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { AmountPaper, useHeld } from "./amount-paper";
import { useFigures } from "./figures";
import { ButtonLink, Lead, Line, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import { StepLine } from "./step-line";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

export const missingSale = ({ account, statement, price }: Visit): NoSale | null => missingToSell(statement, account.position.state, price, account.withdrawable);

/** Bonds back into dollars, from the account. What is deposited is withdrawn on the way. */
export function SellSheet() {
  const { copy } = useCopy();
  const { settle } = usePotosi();
  const { shown, sending, hold } = useHeld(useVisit());
  if (shown === null) return <Waiting />;
  const lacks = sending ? null : missingSale(shown);
  return (
    <PendingGate visit={shown}>
      {lacks === null ? (
        <SellForm visit={shown} hold={hold} />
      ) : (
        <Screen
          intro={
            <>
              <Title>{copy.meta.sell}</Title>
              <Lead testId="sell-not-now" data-lacks={lacks}>
                {copy.sell.cannot[lacks]}
              </Lead>
            </>
          }
          actions={
            lacks === "giveBack" ? (
              <ButtonLink href={ACTION_PATH.giveBack} look="primary">
                {copy.account.actions.giveBack}
              </ButtonLink>
            ) : (
              <ActionButton testId="check-again" action={settle}>
                {copy.instead.again}
              </ActionButton>
            )
          }
        />
      )}
    </PendingGate>
  );
}

function SellForm({ visit, hold }: { visit: Visit; hold: ReturnType<typeof useHeld>["hold"] }) {
  const { copy, locale } = useCopy();
  const { money, fineMoney, exactBonds } = useFigures();
  const { client, account, statement, price } = visit;
  const send = useSend(visit);
  const [step, setStep] = useState<"withdraw" | "sell" | null>(null);
  // Whether the bonds already left Potosí for the wallet: a failure after that did move something.
  const withdrew = useRef(false);
  const t = copy.sell;
  const most = mostToSell(statement, account.withdrawable);
  const input = useAmount(null, most);
  const { amount } = input;
  const sale = saleOf(amount, price.sellPrice ?? 0n);
  const limits = { bonds: exactBonds(most), owed: money(statement.owed) };

  async function sell(): Promise<string> {
    withdrew.current = false;
    let last: "withdraw" | "sell" | null = null;
    try {
      return await send({ kind: "sell", amount }, () =>
        sellBonds(client, account.address, amount, (next) => {
          withdrew.current = last === "withdraw";
          last = next;
          setStep(next);
        }),
      );
    } finally {
      setStep(null);
    }
  }

  return (
    <Screen intro={<Title>{t.title}</Title>}>
      <AmountPaper
        field={<AmountField id="sell-amount" label={t.amount} unit="bonds" input={input} hint={fill(statement.owed > 0n ? t.upToOwing : t.upTo, limits)} above={fill(t.above, limits)} />}
        lines={
          <>
            <Line label={t.value} testId="sell-value">
              {fineMoney(price.sellPrice ?? 0n)}
            </Line>
            <Line label={fill(t.fee, { share: formatShare(LIVE_PARAMS.sellFeeBps, locale) })} testId="sell-fee">
              {money(sale.fee)}
            </Line>
            <Line label={t.receive} testId="sell-receive">
              {money(sale.out)}
            </Line>
          </>
        }
        note={t.happens}
        action={
          <>
            <StepLine steps={amount > statement.wallet ? ["withdraw", "sell"] : ["sell"]} words={t.steps} at={step} />
            <ActionButton testId="sell-submit" replace disabled={sale.out === 0n} explain={(error, text) => (withdrew.current && !(isPotosiError(error) && error.errorName === "Unconfirmed") ? t.halfway : text)} action={() => hold(sell)}>
              {input.fault === "above" ? copy.amount.less : sale.out === 0n ? t.empty : fill(t.submit, { bonds: exactBonds(amount) })}
            </ActionButton>
          </>
        }
      />
    </Screen>
  );
}
