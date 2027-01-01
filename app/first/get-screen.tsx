"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { COST_OF_DOLLARS, accountAfter, capRefusal, capabilitiesOf, formatShare, getDollars, limitUse, proposedAmount, statementOf, type Missing } from "@/lib/potosi";
import { AmountField, useAmount } from "./amount-field";
import { CENT, useCloseDelay, useFigures } from "./figures";
import { Instead, useHandOver, whyNot } from "./instead";
import { missingOf } from "./missing";
import { OperationSteps, useHeld } from "./operation-steps";
import { Line, Waiting } from "./parts";
import { PendingGate } from "./pending";
import type { StepName } from "./progress";
import { PriceGate, PriceNotice } from "./price-refresh";
import { useInSheet } from "./sheet";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

/**
 * Borrowing: how much, against every bond of the account, and what that means, before anything is sent. Bonds that are not set aside yet are, as a first step that the form names. With
 * nothing to take, a sheet shows the same form with what is missing over it,
 * and the address of its own says what to do instead.
 */
export function GetScreen() {
  const inSheet = useInSheet() !== null;
  const { shown, sending, hold } = useHeld(useVisit());
  const lacks = shown === null || sending ? null : missingOf(shown).get;
  useHandOver(lacks !== null, "get-continue");
  if (shown === null) return <Waiting />;
  const form = <GetPaper key={lacks === null ? "ready" : "waiting"} visit={shown} hold={hold} lacks={lacks} />;
  if (lacks !== null && inSheet) return <PendingGate visit={shown}>{form}</PendingGate>;
  // New prices do not bring bonds: only what waits for a price waits here.
  if (lacks !== null && lacks !== "price") return <Instead action="get" lacks={lacks} visit={shown} />;
  return (
    <PendingGate visit={shown}>
      <PriceGate>{lacks === null ? form : <Instead action="get" lacks={lacks} visit={shown} />}</PriceGate>
    </PendingGate>
  );
}

/** The form itself, which is also the last of the first three steps: that one has its own title, and shows it `bare`. */
export function GetPaper({ visit, hold, lacks = null, bare = false }: { visit: Visit; hold: ReturnType<typeof useHeld>["hold"]; lacks?: Missing | null; bare?: boolean }) {
  const { copy, locale } = useCopy();
  const { money, typed, shortMoney, bonds } = useFigures();
  const { mode } = usePotosi();
  const { client, account, statement, price } = visit;
  const send = useSend(visit);
  const t = copy.get;
  const delay = useCloseDelay();
  const off = lacks !== null;
  const most = off ? 0n : (statement.available / CENT) * CENT;
  // Where a cap of the vault, and not the bonds, is what stops it, the refusal is the contract's own.
  const capped = capRefusal(account.standing, most + CENT);
  const why = off && capped !== null ? copy.errors[capped] : whyNot(copy.instead, "get", lacks, statement, money);
  const input = useAmount(off ? null : proposedAmount(most), most, CENT);
  const { amount } = input;
  // The bonds in the wallet stay there when the deposited ones are enough.
  const depositing = statement.wallet > 0n && (amount === 0n ? 1n : amount) > statement.ready;
  // With real money it is said that two things are signed, whoever signs them.
  const twice = depositing && capabilitiesOf(mode).ptsiExchange;
  const steps: StepName[] = depositing ? ["deposit", "mint"] : ["mint"];
  const after = statementOf(accountAfter(depositing ? accountAfter(account, "deposit", statement.wallet) : account, "mint", amount), price);
  const use = (what: typeof after) => limitUse(what, { maxDebt: what.owed + what.ready });
  const { state, percent, fall } = use(after);
  const near = state === "near" || state === "over";
  const share = (whole: number) => formatShare(whole * 100, locale);

  const owe = (
    <Line label={t.owe} testId="get-owe">
      {money(after.owed)}
    </Line>
  );
  return (
    <OperationSteps
      name="get"
      bare={bare}
      questions={[
        {
          title: statement.owed > 0n ? t.more : t.title,
          field: (
            <AmountField
              id="get-amount"
              label={t.amount}
              unit="dollars"
              input={input}
              hint={why ?? fill(t.upTo, { amount: money(most) })}
              above={why ?? (capped === null ? fill(t.above, { amount: money(most) }) : copy.errors[capped])}
              below={fill(t.below, { amount: money(CENT) })}
              // The bar is the limit: what is owed already takes its part of it.
              track={{ before: statement.owed === 0n ? 0 : limitUse(statement, { maxDebt: statement.owed + statement.available }).percent, near }}
            />
          ),
          result: owe,
          ready: !off && amount > 0n,
          cannot: off ? undefined : input.fault === "above" ? copy.amount.less : input.fault === "below" ? copy.amount.more : t.submitEmpty,
        },
      ]}
      main={{ label: t.you, value: typed.dollars(amount), testId: "get-receive" }}
      summary={
        <>
          {owe}
          {depositing ? (
            <Line label={copy.receipt.kept} testId="get-locked">
              {bonds(after.kept)}
            </Line>
          ) : null}
          <Line label={t.cost}>
            <span data-testid="get-cost">{money(COST_OF_DOLLARS)}</span>
            {" · "}
            <span data-testid="get-due" className="font-sans">
              {t.noDue}
            </span>
          </Line>
          <Line label={t.use} testId="get-use">
            {state === "paused" ? "—" : share(percent)}
          </Line>
        </>
      }
      // What puts the bonds at stake comes first.
      note={
        twice || near || state === "calm" ? (
          <>
            {twice ? (
              <span className="mb-2 block text-ink" data-testid="get-twice">
                {copy.exchange.locks}
              </span>
            ) : null}
            {near ? (
              <span className="text-ink" data-testid="get-near">
                {fill(t.near, { fall: share(fall), delay })}
              </span>
            ) : state === "calm" ? (
              <span data-testid="get-distance">{fill(t.distance, { fall: share(fall) })}</span>
            ) : null}
          </>
        ) : null
      }
      notice={<PriceNotice at="form" />}
      doing={{ title: fill(copy.progress.doing.get, { amount: shortMoney(amount) }), steps }}
      action={(step) =>
        hold(() =>
          send({ kind: "mint", amount }, (last) => {
            // The same two operations as always, each told as it starts.
            const told: Parameters<typeof getDollars>[0] = {
              balances: (address) => client.balances(address),
              submit: (operation) => {
                if (operation.kind !== "deposit") last();
                step(operation.kind === "deposit" ? "deposit" : "mint");
                return client.submit(operation);
              },
            };
            return getDollars(told, account.address, amount, depositing);
          }),
        )
      }
    />
  );
}
