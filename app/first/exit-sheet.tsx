"use client";

import { useCopy } from "@/app/copy";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { LIVE_PARAMS, MEMORY_DAYS, exitQuote, formatShare, readExit, type ExitReading } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { AmountPaper, useHeld } from "./amount-paper";
import { useFigures } from "./figures";
import { First, Way } from "./first";
import type { Offer } from "./instead";
import { missingOf } from "./missing";
import { Line, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

type ExitVisit = Visit & { exit: ExitReading };

/** Dollars back into bonds when the price sources fail: it asks none of them. */
export function ExitSheet() {
  const { copy } = useCopy();
  const visit = useVisit();
  const reading = useFollowing(async (reader, account) => (account === null ? null : readExit(reader, account)));
  const { shown, hold } = useHeld<ExitVisit>(visit === null || reading.data === null ? null : { ...visit, exit: reading.data });
  if (shown === null) return <Waiting>{reading.failed ? <p className="text-body text-muted">{copy.common.readFailed}</p> : null}</Waiting>;
  return (
    <PendingGate visit={shown}>
      <ExitForm key={shown.exit.lacks === null ? "ready" : "waiting"} visit={shown} hold={hold} />
    </PendingGate>
  );
}

/** What helps: without dollars, taking some out if that can be done. */
function helpFor(visit: ExitVisit): Offer {
  if (visit.exit.lacks !== "dollars") return "again";
  return missingOf(visit).get === null ? "get" : visit.statement.bonds === 0n ? "testBonds" : "again";
}

function ExitForm({ visit, hold }: { visit: ExitVisit; hold: ReturnType<typeof useHeld>["hold"] }) {
  const { copy, locale } = useCopy();
  const { money, exactMoney, shortMoney, bonds } = useFigures();
  const { client, account } = visit;
  const { terms, most, lacks } = visit.exit;
  const send = useSend(visit);
  const t = copy.exit;
  const off = lacks !== null;
  const input = useAmount(null, off ? 0n : most);
  const { amount } = input;
  const quote = exitQuote(amount, terms);
  const share = formatShare(terms.maxExtraBps, locale);
  // With fewer bonds to pay with than the dollars in the wallet, the most is what those bonds cover.
  const short = most < account.balances.ptsi;

  return (
    <Screen intro={<Title>{t.title}</Title>}>
      <AmountPaper
        first={
          lacks === null ? null : (
            <First lacks={lacks} text={t.cannot[lacks]}>
              <Way offers={[helpFor(visit)]} visit={visit} />
            </First>
          )
        }
        field={<AmountField id="exit-amount" label={t.amount} unit="dollars" input={input} hint={fill(short ? t.upToBonds : t.upTo, { amount: money(most) })} above={fill(t.above, { amount: money(most) })} off={off} />}
        lines={
          <>
            <Line label={t.give} testId="exit-give">
              {money(amount)}
            </Line>
            <Line label={t.receive} testId="exit-receive">
              {bonds(quote.out)}
            </Line>
            <Line label={t.extra} testId="exit-extra">
              {quote.extra === null ? t.closed : bonds(quote.extra)}
            </Line>
          </>
        }
        help={off ? null : fill(t.why, { share })}
        details={
          <>
            <p>{fill(t.how, { days: MEMORY_DAYS, share, fee: formatShare(LIVE_PARAMS.redeemFeeBps, locale) })}</p>
            <p>{t.normal}</p>
            <p>{t.owing}</p>
          </>
        }
        action={
          <ActionButton testId="exit-submit" replace look={off ? "off" : "primary"} disabled={off || quote.out === 0n} doing={{ title: fill(copy.progress.doing.exit, { amount: shortMoney(amount) }), steps: ["network"] }} action={() => hold(() => send({ kind: "exit", amount }, () => client.submit({ kind: "exit", caller: account.address, ptsiAmount: amount, target: null })))}>
            {off ? t.title : input.fault === "above" ? copy.amount.less : quote.out === 0n ? t.empty : fill(t.submit, { amount: exactMoney(amount) })}
          </ActionButton>
        }
      />
    </Screen>
  );
}
