"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { TEST_USDC, bondsFor, formatWhole, isPotosiError, leastBonds, mostToSpend, type Desk } from "@/lib/potosi";
import { ActionButton, type BUTTON } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { AmountPaper, useHeld } from "./amount-paper";
import { useFigures } from "./figures";
import { useHandOver } from "./instead";
import { Document, INLINE_LINK, Lead, Line, Note, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

type OpenDesk = Extract<Desk, { available: true }>;
type BuyVisit = Visit & { desk: OpenDesk };
type Hold = ReturnType<typeof useHeld>["hold"];

/** Test bonds for test USDC, from the desk that stands in for the issuer's. Where there is no desk nothing is said of it: the visit goes to the bonds. */
export function BuyScreen() {
  const { client } = usePotosi();
  const router = useRouter();
  const visit = useVisit();
  const reading = useFollowing(async (reader, account) => (account === null ? null : reader.desk(account)));
  const desk = reading.data?.available ? reading.data : null;
  const { shown, hold } = useHeld<BuyVisit>(visit === null || desk === null ? null : { ...visit, desk });
  const closed = client !== null && !client.sellsBonds;
  useEffect(() => {
    if (closed) router.replace("/bonds");
  }, [closed, router]);
  const unable = shown === null ? null : shown.desk.price === null ? "stale" : shown.desk.stock === 0n ? "empty" : null;
  useHandOver(shown?.desk.usdc === 0n, "buy-submit");

  if (closed || shown === null) return <Waiting place="bonds" />;
  return (
    <PendingGate place="bonds" visit={shown}>
      {unable !== null ? <NotNow why={unable} /> : shown.desk.usdc === 0n ? <NoUsdc visit={shown} /> : <BuyForm visit={shown} hold={hold} />}
    </PendingGate>
  );
}

function Words() {
  const { copy } = useCopy();
  return (
    <>
      <Title>{copy.buy.title}</Title>
      <Lead testId="buy-who-sells">{copy.buy.text}</Lead>
    </>
  );
}

/** The official value is too old, or the desk has sold everything. */
function NotNow({ why }: { why: "stale" | "empty" }) {
  const { copy } = useCopy();
  const { settle } = usePotosi();
  const t = copy.buy.notNow;
  return (
    <Screen
      back="room"
      place="bonds"
      intro={
        <>
          <Title>{t.title}</Title>
          <Lead testId="buy-not-now" data-lacks={why}>
            {t[why]}
          </Lead>
        </>
      }
      actions={
        <ActionButton testId="check-again" action={settle}>
          {copy.instead.again}
        </ActionButton>
      }
    />
  );
}

/** Asks the test USDC's faucet for a thousand. */
function TestUsdcButton({ visit, look }: { visit: BuyVisit; look: keyof typeof BUTTON }) {
  const { copy, locale } = useCopy();
  const { settle } = usePotosi();
  const { client, account, desk } = visit;
  // The faucet brings the wallet up to an amount. Trying again asks for the same one, so a lost answer gives nothing twice.
  const upTo = useRef<bigint | null>(null);
  return (
    <ActionButton
      testId="get-usdc"
      look={look}
      explain={(error, text) => (isPotosiError(error) && error.errorName === "FaucetCapReached" ? copy.buy.usdcUsed : text)}
      action={async () => {
        upTo.current ??= desk.usdc + TEST_USDC;
        await client.takeTestUsdc(account.address, upTo.current);
        upTo.current = null;
        await settle();
      }}
    >
      {fill(copy.buy.getUsdc, { amount: formatWhole(TEST_USDC, locale) })}
    </ActionButton>
  );
}

function NoUsdc({ visit }: { visit: BuyVisit }) {
  const { copy } = useCopy();
  const { usdc, fineMoney } = useFigures();
  const t = copy.buy;
  return (
    <Screen back="room" place="bonds" intro={<Words />}>
      <Document gap="gap-3">
        <Line label={t.have} testId="buy-usdc">
          {usdc(visit.desk.usdc)}
        </Line>
        <Line label={t.value} testId="buy-value">
          {fineMoney(visit.desk.price!)}
        </Line>
        <TestUsdcButton visit={visit} look="primary" />
        <p className="text-[14px] leading-[1.4] text-muted lg:text-pretty">{t.usdcIs}</p>
      </Document>
    </Screen>
  );
}

function BuyForm({ visit, hold }: { visit: BuyVisit; hold: Hold }) {
  const { copy } = useCopy();
  const { usdc, bonds, fineMoney } = useFigures();
  const { client, account, desk } = visit;
  const send = useSend(visit);
  const t = copy.buy;
  const price = desk.price!;
  const most = mostToSpend(desk);
  const input = useAmount(most, most);
  const { amount } = input;
  const receives = bondsFor(amount, price);
  const limit = { usdc: usdc(most) };

  return (
    <Screen
      back="room"
      place="bonds"
      intro={<Words />}
      more={
        <section data-testid="usdc-source" className="mt-2 flex flex-col gap-0.5 border-t border-line pt-3 text-[14px] leading-[1.4] text-muted">
          <p>{t.usdcIs}</p>
          <TestUsdcButton visit={visit} look="link" />
        </section>
      }
    >
      <AmountPaper
        field={
          <AmountField
            id="buy-amount"
            label={t.amount}
            unit="usdc"
            input={input}
            hint={fill(t.upTo, { usdc: usdc(desk.usdc) })}
            above={fill(most === desk.usdc ? t.above : t.aboveStock, limit)}
          />
        }
        lines={
          <>
            <Line label={t.pay} testId="buy-pay">
              {usdc(amount)}
            </Line>
            <Line label={t.receive} testId="buy-receive">
              {bonds(receives)}
            </Line>
            <Line label={t.value} testId="buy-value">
              {fineMoney(price)}
            </Line>
          </>
        }
        note={t.happens}
        action={
          <ActionButton
            testId="buy-submit"
            replace
            disabled={receives === 0n}
            explain={(error, text) => (isPotosiError(error) && error.errorName === "StalePrice" ? t.notNow.stale : text)}
            action={() => hold(() => send({ kind: "buy", amount, before: desk.usdc }, () => client.buyBonds(account.address, amount, leastBonds(receives))))}
          >
            {input.fault === "above" ? copy.amount.less : receives === 0n ? t.empty : fill(t.submit, { usdc: usdc(amount) })}
          </ActionButton>
        }
      />
    </Screen>
  );
}

/** The quiet way to the desk, in the words of the screen it is on. Nothing where there is no desk. */
export function BuyLink({ children }: { children: string }) {
  const { client } = usePotosi();
  if (client?.sellsBonds !== true) return null;
  return (
    <Note className="-my-1">
      <Link href="/buy" data-testid="buy-bonds" className={`inline-flex min-h-11 items-center ${INLINE_LINK}`}>
        {children}
      </Link>
    </Note>
  );
}
