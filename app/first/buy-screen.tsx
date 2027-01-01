"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { TEST_USDC, bondsFor, bondsFromFaucet, capabilitiesOf, formatWhole, isPotosiError, leastBonds, mostToSpend, moveBonds, type Desk } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { AmountField, useAmount } from "./amount-field";
import { BuyBondScreen } from "./exchange-screen";
import { useFigures } from "./figures";
import { useHandOver } from "./instead";
import { OperationSteps, useHeld } from "./operation-steps";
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

/** Where bonds come from: on mainnet they are bought on Stellar's own exchange. */
export function BuyScreen() {
  return capabilitiesOf(usePotosi().mode).bondExchange ? <BuyBondScreen /> : <DeskScreen />;
}

/** Test bonds for test USDC, from the desk that stands in for the issuer's. Where there is no desk nothing is said of it: the visit goes to the bonds. */
function DeskScreen() {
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
  useHandOver(lacks === "usdc", "buy-continue");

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

/** Asks the test USDC's faucet for a thousand. Offered once, in the place of Continue, while the account has none. */
function TestUsdcButton({ visit }: { visit: BuyVisit }) {
  const { copy, locale } = useCopy();
  const { settle } = usePotosi();
  const { client, account, desk } = visit;
  // The faucet brings the wallet up to an amount. Trying again asks for the same one, so a lost answer gives nothing twice.
  const upTo = useRef<bigint | null>(null);
  return (
    <ActionButton
      testId="get-usdc"
      doing={{ title: fill(copy.progress.doing.testUsdc, { usdc: `${formatWhole(TEST_USDC, locale)} ${copy.amount.usdc}` }), steps: ["network"] }}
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
  // With no USDC the usual line says it.
  const why = lacks === null || lacks === "usdc" ? null : lacks === "stopped" ? copy.instead.stopped.title : t.notNow[lacks];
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

  const get = (
    <Line label={t.receive} testId="buy-receive">
      {bonds(receives)}
    </Line>
  );
  return (
    <OperationSteps
      name="buy"
      faucet={lacks === "usdc" ? <TestUsdcButton visit={visit} /> : null}
      questions={[
        {
          title: t.title,
          field: (
            <AmountField
              id="buy-amount"
              label={t.amount}
              unit="usdc"
              input={input}
              hint={why ?? fill(t.upTo, { usdc: typed.usdc(desk.usdc) })}
              above={why ?? fill(most === desk.usdc ? t.above : t.aboveStock, limit)}
            />
          ),
          result: get,
          ready: !off && receives > 0n,
          cannot: off ? undefined : input.fault === "above" ? copy.amount.less : t.empty,
        },
      ]}
      main={{ label: t.receive, value: bonds(receives), testId: "buy-receive" }}
      summary={
        <>
          <Line label={t.pay} testId="buy-pay">
            {typed.usdc(amount)}
          </Line>
          <Line label={t.value} testId="buy-value">
            {price === null ? "—" : fineMoney(price)}
          </Line>
          <Line label={t.fee} testId="buy-fee" figure="font-sans font-medium">
            {t.none}
          </Line>
        </>
      }
      explain={(error, text) => (isPotosiError(error) && error.errorName === "StalePrice" ? t.notNow.stale : text)}
      doing={{ title: fill(copy.progress.doing.buy, { bonds: bonds(receives) }), steps: ["buy", "deposit"] }}
      action={(step) => hold(() => buy(step))}
    />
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
