"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { HOME } from "@/app/ui/places";
import { fill } from "@/lib/i18n";
import { DEAR_BPS, EXCHANGES, EXCHANGE_SLIPPAGE_BPS, MAINNET, SCALE, explorerLinks, formatShare, isPotosiError, type ExchangeKind, type ExchangeQuote, type ExchangeToken } from "@/lib/potosi";
import { AmountField, useAmount } from "./amount-field";
import { failureText } from "./button-look";
import { useFigures } from "./figures";
import { OperationSteps, useHeld } from "./operation-steps";
import { ButtonLink, Line, Waiting } from "./parts";
import { PendingGate } from "./pending";
import type { StepName } from "./progress";
import { useInSheet } from "./sheet";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

/** So long after the last digit the network is asked, and so often again while the form is open. */
const ASK_AFTER_MS = 350;
const ASK_EVERY_MS = 12_000;

const STEP: Record<ExchangeKind, StepName> = { buy_bond: "buy", sell_bond: "sell", to_usdc: "swap", to_ptsi: "swap" };
const UNIT: Record<ExchangeToken, "usdc" | "bonds" | "dollars"> = { USDC: "usdc", BOND: "bonds", PTSI: "dollars" };

interface Asked {
  quote: ExchangeQuote | null;
  /** Why there is none, in a sentence. null while it is asked. */
  problem: string | null;
}

/** What the network gives for `amount`, asked again while it is on screen. Nothing while it does not belong to the amount that is typed. */
function useQuote({ client, account: { address } }: Visit, kind: ExchangeKind, amount: bigint, held: boolean): Asked {
  const { copy } = useCopy();
  const [answer, setAnswer] = useState<Asked & { amount: bigint }>({ quote: null, problem: null, amount: 0n });
  const { errors } = copy;
  useEffect(() => {
    if (amount === 0n || held) return;
    let over = false;
    let timer: ReturnType<typeof setTimeout>;
    const ask = async () => {
      let next: Asked | null;
      try {
        next = { quote: await client.quoteExchange(address, kind, amount), problem: null };
      } catch (error) {
        next = { quote: null, problem: failureText(error, errors) };
      }
      if (over) return;
      setAnswer({ ...next, amount });
      timer = setTimeout(ask, ASK_EVERY_MS);
    };
    timer = setTimeout(ask, ASK_AFTER_MS);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [client, address, kind, amount, held, errors]);
  return answer.amount === amount ? answer : { quote: null, problem: null };
}

/** What the account holds of what each swap gives. */
function holds({ account }: Visit, token: ExchangeToken): bigint {
  return token === "USDC" ? (account.standing?.usdc ?? 0n) : token === "PTSI" ? account.balances.ptsi : account.balances.bond;
}

/** One of the swaps of mainnet: how much, what the network gives for it now, and the button that sends it. */
export function ExchangeScreen({ kind, onBack, notice, other }: { kind: ExchangeKind; onBack?: () => void; notice?: ReactNode; other?: ReactNode }) {
  const { shown, sending, hold } = useHeld(useVisit());
  if (shown === null) return <Waiting />;
  const empty = !sending && holds(shown, EXCHANGES[kind].gives) === 0n;
  return (
    <PendingGate visit={shown}>
      <ExchangeForm key={`${kind} ${empty}`} kind={kind} visit={shown} sending={sending} hold={hold} empty={empty} onBack={onBack} notice={notice} other={other} />
    </PendingGate>
  );
}

function ExchangeForm({ kind, visit, sending, hold, empty, onBack, notice, other }: { kind: ExchangeKind; visit: Visit; sending: boolean; hold: ReturnType<typeof useHeld>["hold"]; empty: boolean; onBack?: () => void; notice?: ReactNode; other?: ReactNode }) {
  const { copy, locale } = useCopy();
  const { typed, fineMoney } = useFigures();
  const { client, account, statement } = visit;
  const send = useSend(visit);
  const t = copy.exchange;
  const words = t[kind];
  // On an exchange it has a price and an official value to compare. In the pool it is one dollar for another.
  const { gives, gets, where } = EXCHANGES[kind];
  const listed = where === "exchange";
  const most = holds(visit, gives);
  // What was borrowed or bought is usually changed whole. Selling the bonds is not what somebody comes to do with all of them.
  const input = useAmount(kind === "sell_bond" || kind === "to_ptsi" ? null : most, most);
  const { amount } = input;
  const { quote, problem } = useQuote(visit, kind, amount, sending);
  const write = (token: ExchangeToken, value: bigint) => typed[UNIT[token]](value);
  const share = (bps: number) => formatShare(bps, locale);

  const receives = quote === null ? "…" : write(gets, quote.receives);
  const locked = kind === "sell_bond" && empty && statement.kept > 0n;
  const hint = empty ? (locked ? t.locked : t.none[gives]) : fill(t.upTo, { amount: write(gives, most) });
  const steps: StepName[] = [...(quote?.trust ? (["allowAsset"] as const) : []), STEP[kind]];
  const cost = quote === null ? null : (
    <Line label={quote.costBps < 0 ? t.gain : t.cost} testId="exchange-cost">
      {share(Math.abs(quote.costBps))}
    </Line>
  );

  const result = (
    <div className="flex flex-col gap-3">
      {problem === null ? (
        <>
          <Line label={t.receive} testId="exchange-receive">
            {amount === 0n ? write(gets, 0n) : receives}
          </Line>
          {quote === null || amount === 0n ? null : cost}
        </>
      ) : (
        <p role="alert" data-testid="exchange-problem" className="text-small leading-[1.4] text-danger">
          {problem}
        </p>
      )}
      {other}
    </div>
  );

  async function exchange(step: (at: StepName) => void): Promise<string> {
    const agreed = quote!;
    return send({ kind, amount: agreed.amount, before: most }, (last) =>
      client.exchange(account.address, agreed, (at) => {
        if (at === "exchange") last();
        step(at === "trust" ? "allowAsset" : STEP[kind]);
      }),
    );
  }

  return (
    <OperationSteps
      name="exchange"
      onBack={onBack}
      notice={notice}
      faucet={empty ? <WayOut kind={kind} locked={locked} /> : null}
      questions={[
        {
          title: words.title,
          field: <AmountField id="exchange-amount" label={words.amount} unit={UNIT[gives]} input={input} hint={hint} above={fill(t.above, { amount: write(gives, most) })} />,
          result,
          ready: quote !== null && amount > 0n,
          cannot: input.fault === "above" ? copy.amount.less : amount === 0n ? t.empty : problem === null ? t.asking : undefined,
        },
      ]}
      main={{ label: t.receive, value: receives, testId: "exchange-receive" }}
      summary={
        quote === null ? null : (
          <>
            <Line label={t.give} testId="exchange-give">
              {write(gives, amount)}
            </Line>
            <Line label={t.least} testId="exchange-least">
              {write(gets, quote.least)}
            </Line>
            <Line label={listed ? t.price : fill(t.each, { unit: write(gives, SCALE) })} testId="exchange-rate">
              {listed ? fineMoney(quote.rate) : write(gets, quote.rate)}
            </Line>
            {listed ? (
              <Line label={t.official} testId="exchange-official">
                {fineMoney(quote.reference)}
              </Line>
            ) : null}
            {cost}
            {quote.pool === null ? null : (
              <Line label={t.pool} testId="exchange-pool">
                {typed.dollars(quote.pool.ptsi)} · {typed.usdc(quote.pool.usdc)}
              </Line>
            )}
          </>
        )
      }
      note={
        <span className="flex flex-col gap-2" data-testid="exchange-note">
          {quote !== null && quote.costBps >= DEAR_BPS ? <span className="text-ink" data-testid="exchange-dear">{fill(t.dear, { cost: share(quote.costBps) })}</span> : null}
          <span>{fill(t.moves, { share: share(Number(EXCHANGE_SLIPPAGE_BPS)) })}</span>
          {quote?.trust ? <span data-testid="exchange-trust">{fill(t.trust, { asset: quote.trust.split(":")[0] })}</span> : null}
        </span>
      }
      explain={(error, text) => (isPotosiError(error) && error.errorName === "BelowMinimum" ? t.moved : text)}
      doing={{ title: words.doing, steps }}
      action={(step) => hold(() => exchange(step))}
    />
  );
}

/** With nothing to give, the one button leads to where some comes from. */
function WayOut({ kind, locked }: { kind: ExchangeKind; locked: boolean }) {
  const { copy } = useCopy();
  const inSheet = useInSheet() !== null;
  const t = copy.exchange.ways;
  const [href, text] = locked ? ["/withdraw", t.unlock] : EXCHANGES[kind].gives === "USDC" ? [inSheet ? "/receive" : HOME, t.usdc] : kind === "sell_bond" ? ["/buy", t.buy] : ["/get", t.borrow];
  return (
    <ButtonLink href={href} look="primary" testId="exchange-way">
      {text}
    </ButtonLink>
  );
}

const LINK = "inline-flex min-h-11 w-fit items-center text-small underline underline-offset-2 hover:text-positive";

/** What the issuer of the bond can do, before anybody buys it. */
export function BondTerms() {
  const t = useCopy().copy.network.bond;
  return (
    <div className="flex flex-col">
      <p data-testid="bond-terms" className="border border-danger p-3 text-small leading-[1.45]">
        {t.rules}
      </p>
      <a href={explorerLinks(MAINNET.explorer).asset(MAINNET.deployment.classicBond!)} target="_blank" rel="noopener noreferrer" data-testid="bond-explorer" className={LINK}>
        {t.see}
      </a>
    </div>
  );
}

/** Buying the bond on Stellar's exchange. Whoever has it in another wallet finds here how to bring it. */
export function BuyBondScreen() {
  const t = useCopy().copy.exchange;
  const inSheet = useInSheet() !== null;
  const trusts = useVisit()?.account.standing?.trustsBond === true;
  return (
    <ExchangeScreen
      kind="buy_bond"
      notice={<BondTerms />}
      other={
        inSheet && !trusts ? (
          <ButtonLink href="/ustry" look="plain" testId="buy-elsewhere-way">
            {t.elsewhere}
          </ButtonLink>
        ) : undefined
      }
    />
  );
}

/** PTSI into USDC, which is what a bank takes, and back. */
export function ConvertSheet() {
  const { mode } = usePotosi();
  const visit = useVisit();
  if (mode !== "mainnet" || visit === null) return <Waiting />;
  // With no dollars of Potosí there is nothing to change into USDC: somebody who owes comes for the other way.
  return <Convert start={visit.account.balances.ptsi === 0n ? "to_ptsi" : "to_usdc"} />;
}

function Convert({ start }: { start: "to_usdc" | "to_ptsi" }) {
  const t = useCopy().copy.exchange;
  const [kind, setKind] = useState<"to_usdc" | "to_ptsi">(start);
  const other = kind === "to_usdc" ? "to_ptsi" : "to_usdc";
  return (
    <ExchangeScreen
      kind={kind}
      other={
        <button type="button" data-testid="convert-flip" onClick={() => setKind(other)} className={`${LINK} text-muted`}>
          {t[other].flip}
        </button>
      }
    />
  );
}
