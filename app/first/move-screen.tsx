"use client";

import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { accountAfter, isPotosiError, moveBonds, offeredToWithdraw, statementOf, worthOf, type Missing } from "@/lib/potosi";
import { AmountField, useAmount } from "./amount-field";
import { useFigures } from "./figures";
import { Instead, useHandOver, whyNot } from "./instead";
import { missingOf } from "./missing";
import { OperationSteps, useHeld } from "./operation-steps";
import { Line, Waiting } from "./parts";
import { PendingGate } from "./pending";
import { useInSheet } from "./sheet";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

type Kind = "deposit" | "withdraw";
type Hold = ReturnType<typeof useHeld>["hold"];

/** Bonds from the wallet into Potosí, or back: how many, what that changes, and the receipt. With none to move, a sheet shows the form with what is missing, and the address says what to do instead. */
export function MoveScreen({ kind }: { kind: Kind }) {
  const inSheet = useInSheet() !== null;
  const { shown, sending, hold } = useHeld(useVisit());
  const lacks = shown === null || sending ? null : missingOf(shown)[kind];
  useHandOver(lacks !== null, `${kind}-continue`);
  if (shown === null) return <Waiting />;
  return (
    <PendingGate visit={shown}>
      {lacks === null || inSheet ? <MoveForm key={lacks === null ? "ready" : "waiting"} kind={kind} visit={shown} hold={hold} lacks={lacks} /> : <Instead action={kind} lacks={lacks} visit={shown} />}
    </PendingGate>
  );
}

function MoveForm({ kind, visit, hold, lacks }: { kind: Kind; visit: Visit; hold: Hold; lacks: Missing | null }) {
  const { copy } = useCopy();
  const { money, bonds, typed } = useFigures();
  const { client, account, statement, price } = visit;
  const send = useSend(visit);
  const t = copy.move;
  const words = t[kind];
  const owing = kind === "withdraw" && statement.owed > 0n;
  const off = lacks !== null;
  const why = whyNot(copy.instead, kind, lacks, statement, money);
  const most = off ? 0n : kind === "deposit" ? statement.wallet : offeredToWithdraw(account.withdrawable, statement.owed);
  // While something is owed, how many bonds to take is a decision: nothing is proposed.
  const input = useAmount(owing || off ? null : most, most);
  const { amount } = input;
  const after = statementOf(accountAfter(account, kind, amount), price);
  const limits = { bonds: typed.bonds(most), owed: money(statement.owed) };

  const kept = (
    <Line label={words.kept} testId={`${kind}-kept`}>
      {bonds(after.kept)}
    </Line>
  );
  return (
    <OperationSteps
      name={kind}
      questions={[
        {
          title: words.title,
          field: (
            <AmountField
              id={`${kind}-amount`}
              label={t.amount}
              unit="bonds"
              input={input}
              hint={why ?? fill(owing ? copy.move.withdraw.upToOwing : words.upTo, limits)}
              above={why ?? fill(owing ? copy.move.withdraw.aboveOwing : words.above, limits)}
            />
          ),
          result: kept,
          ready: !off && amount > 0n,
          cannot: off ? undefined : input.fault === "above" ? copy.amount.less : t.empty,
        },
      ]}
      main={{ label: words.you, value: typed.bonds(amount), testId: `${kind}-bonds` }}
      summary={
        <>
          {kept}
          <Line label={words.wallet} testId={`${kind}-wallet`}>
            {bonds(after.wallet)}
          </Line>
          {kind === "deposit" ? (
            <Line label={words.then} testId={`${kind}-then`}>
              {money(after.ready)}
            </Line>
          ) : (
            <Line label={t.worth} testId={`${kind}-worth`}>
              {money(worthOf(amount, price))}
            </Line>
          )}
        </>
      }
      note={words.happens}
      // The most that can be withdrawn moves with the price, which may be newer than the one on screen.
      explain={(error, text) => (owing && isPotosiError(error) && error.errorName === "AboveLimit" ? copy.move.withdraw.moved : text)}
      doing={{ title: fill(copy.progress.doing[kind], { bonds: bonds(amount) }), steps: ["network"] }}
      action={() => hold(() => send({ kind, amount }, () => moveBonds(client, account.address, kind, amount)))}
    />
  );
}
