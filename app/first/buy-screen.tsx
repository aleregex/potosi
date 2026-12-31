"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { TEST_USDC, bondsFor, bondsFromFaucet, formatWhole, isPotosiError, leastBonds, mostToSpend, moveBonds, type Desk } from "@/lib/potosi";
import { ActionButton, type BUTTON } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { AmountPaper, useHeld } from "./amount-paper";
import { useFigures } from "./figures";
import { First, Way } from "./first";
import { useHandOver } from "./instead";
import { ButtonLink, Lead, Line, Screen, Title, Waiting } from "./parts";
import { PendingGate } from "./pending";
import type { StepName } from "./progress";
import { useInSheet } from "./sheet";
import { TestBondsButton, sellsHere, useBondSource } from "./test-bonds";
import { useSend } from "./use-send";
import { useVisit, type Visit } from "./use-statement";

type OpenDesk = Extract<Desk, { available: true }>;
type BuyVisit = Visit & { desk: OpenDesk };
type Hold = ReturnType<typeof useHeld>["hold"];

/** Test bonds for test USDC, from the desk that stands in for the issuer's. Where there is no desk nothing is said of it: the visit goes to the bonds. */
export function BuyScreen() {
  const { client, mode } = usePotosi();
  const router = useRouter();
  const inSheet = useInSheet() !== null;
  const visit = useVisit();
  const reading = useFollowing(async (reader, account) => (account === null ? null : reader.desk(account)));
  const desk = reading.data?.available ? reading.data : null;
  const { shown, hold } = useHeld<BuyVisit>(visit === null || desk === null ? null : { ...visit, desk });
  const closed = client !== null && !sellsHere(client, bondsFromFaucet(mode));
  useEffect(() => {
    if (closed && !inSheet) router.replace("/bonds");
  }, [closed, inSheet, router]);
  const lacks = shown === null ? null : whyNot(shown);
  useHandOver(lacks === "usdc", "buy-submit");

  if (closed) return inSheet ? <NoDesk /> : <Waiting />;
  if (shown === null) return <Waiting />;
  return (
    <PendingGate visit={shown}>
      <BuyForm key={lacks === null ? "ready" : "waiting"} visit={shown} hold={hold} lacks={lacks} />
    </PendingGate>
  );
}

type NoPurchase = "stopped" | "stale" | "empty" | "usdc";

/** The issuer stopped the account, the official value is too old, the desk has sold everything, or there is no test USDC yet. */
function whyNot({ account, desk }: BuyVisit): NoPurchase | null {
  if (account.position.state !== "active") return "stopped";
  if (desk.price === null) return "stale";
  if (desk.stock === 0n) return "empty";
  return desk.usdc === 0n ? "usdc" : null;
}

/** Where nobody sells bonds here, the round button says where they come from. */
function NoDesk() {
  const { copy } = useCopy();
  const visit = useVisit();
  const source = useBondSource(null);
  return (
    <Screen
      intro={
        <>
          <Title>{copy.meta.buy}</Title>
          <Lead testId="buy-elsewhere">{source.text}</Lead>
        </>
      }
      actions={source.faucet && visit !== null ? <TestBondsButton statement={visit.statement} look="primary" /> : undefined}
    />
  );
}

/** What has to happen before anything can be bought, over the form. */
function FirstToBuy({ lacks, visit }: { lacks: NoPurchase; visit: BuyVisit }) {
  const { copy } = useCopy();
  const { typed } = useFigures();
  const t = copy.buy;
  if (lacks === "usdc") {
    return (
      <First
        lacks={lacks}
        text={
          <>
            {t.have} <span data-testid="buy-usdc">{typed.usdc(visit.desk.usdc)}</span>.
          </>
        }
      >
        <TestUsdcButton visit={visit} look="primary" />
      </First>
    );
  }
  return (
    <First lacks={lacks} text={lacks === "stopped" ? copy.instead.stopped.title : t.notNow[lacks]}>
      <Way offers={["again"]} visit={visit} />
    </First>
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
      doing={{ title: fill(copy.progress.doing.testUsdc, { usdc: `${formatWhole(TEST_USDC, locale)} ${copy.amount.usdc}` }), steps: ["network"] }}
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

function BuyForm({ visit, hold, lacks }: { visit: BuyVisit; hold: Hold; lacks: NoPurchase | null }) {
  const { copy } = useCopy();
  const { typed, bonds, fineMoney } = useFigures();
  const { client, account, desk } = visit;
  const send = useSend(visit);
  const t = copy.buy;
  const { price } = desk;
  const off = lacks !== null;
  const most = off ? 0n : mostToSpend(desk);
  const input = useAmount(off ? null : most, most);
  const { amount } = input;
  const receives = price === null ? 0n : bondsFor(amount, price);
  const limit = { usdc: typed.usdc(most) };

  /** Buys, and then deposits what was bought. The receipt of the purchase says whether the second one happened. */
  async function buy(step: (at: StepName) => void): Promise<string> {
    let bought = 0n;
    const receipt = await send({ kind: "buy", amount, before: desk.usdc }, async () => {
      const purchase = await client.buyBonds(account.address, amount, leastBonds(receives));
      bought = purchase.bonds;
      return purchase;
    });
    // An earlier purchase whose answer was lost is only looked up: its bonds wait in the wallet.
    if (bought === 0n) return receipt;
    step("deposit");
    await send({ kind: "deposit", amount: bought }, () => moveBonds(client, account.address, "deposit", bought)).catch(() => {});
    return receipt;
  }

  return (
    <Screen
      back="room"
      intro={<Title>{t.title}</Title>}
    >
      <AmountPaper
        first={off ? <FirstToBuy lacks={lacks} visit={visit} /> : null}
        field={
          <AmountField
            id="buy-amount"
            label={t.amount}
            unit="usdc"
            input={input}
            hint={fill(t.upTo, { usdc: typed.usdc(desk.usdc) })}
            above={fill(most === desk.usdc ? t.above : t.aboveStock, limit)}
            off={off}
          />
        }
        lines={
          <>
            <Line label={t.pay} testId="buy-pay">
              {typed.usdc(amount)}
            </Line>
            <Line label={t.receive} testId="buy-receive">
              {bonds(receives)}
            </Line>
            <Line label={t.value} testId="buy-value">
              {price === null ? "—" : fineMoney(price)}
            </Line>
          </>
        }
        help={off ? null : t.happens}
        signatures={off ? 0 : 2}
        details={
          <>
            <p data-testid="buy-who-sells">{t.text}</p>
            <p>{t.noFee}</p>
            <div data-testid="usdc-source" className="flex flex-col gap-2.5">
              <p>{t.usdcIs}</p>
              {off ? null : <TestUsdcButton visit={visit} look="quiet" />}
            </div>
          </>
        }
        action={
          <ActionButton
            testId="buy-submit"
            replace
            look={off ? "off" : "primary"}
            disabled={off || receives === 0n}
            explain={(error, text) => (isPotosiError(error) && error.errorName === "StalePrice" ? t.notNow.stale : text)}
            doing={{ title: fill(copy.progress.doing.buy, { bonds: bonds(receives) }), steps: ["buy", "deposit"] }}
            action={(step) => hold(() => buy(step))}
          >
            {off ? copy.meta.buy : input.fault === "above" ? copy.amount.less : receives === 0n ? t.empty : fill(t.submit, { usdc: typed.usdc(amount) })}
          </ActionButton>
        }
      />
    </Screen>
  );
}

/** The way to the desk. Nothing where there is no desk. */
export function BuyLink() {
  const { copy } = useCopy();
  const { client } = usePotosi();
  if (client?.sellsBonds !== true) return null;
  return (
    <ButtonLink href="/buy" look="outlined" testId="buy-bonds">
      {copy.bonds.withUsdc}
    </ButtonLink>
  );
}
