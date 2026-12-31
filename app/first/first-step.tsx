"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi, type Snapshot } from "@/app/potosi-provider";
import { Glyph } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";
import { TEST_USDC, bondsFromFaucet, firstStep, formatWhole, haveWithUsdc, isPotosiError, statementOf, usdcOf, type Activity, type Desk, type FirstStep, type Statement } from "@/lib/potosi";
import { ActionButton, type BUTTON } from "./action-button";
import { missingOf } from "./missing";
import { PlaceButton } from "./place-screen";
import type { SheetState } from "./sheet";
import { TestBondsButton, sellsHere, useBondSource } from "./test-bonds";
import type { Visit } from "./use-statement";

/** Everything the account has, as it was when its test USDC was read: the lines and their sum belong to one moment. */
export interface Whole {
  statement: Statement;
  /** Potosí's dollars in the wallet. */
  dollars: bigint;
  /** The desk's test USDC in the wallet. */
  usdc: bigint;
  /** Whether there is a desk, and so USDC to speak of. */
  counted: boolean;
  /** Bonds, USDC and dollars, less what is owed. */
  have: bigint;
}

interface AtDesk {
  /** What the desk says of the account. null where nobody sells bonds, and until it answers. */
  desk: Desk | null;
  /** null until the desk answered once, or failed to. */
  whole: Whole | null;
}

const DeskContext = createContext<AtDesk | null>(null);

function wholeOf({ account, price }: Snapshot, desk: Desk | null): Whole | null {
  if (account === null) return null;
  const statement = statementOf(account, price);
  const usdc = usdcOf(desk);
  return { statement, dollars: account.balances.ptsi, usdc, counted: desk?.available === true, have: haveWithUsdc(statement, usdc) };
}

/**
 * Reads the desk once for everything under it, and again after every change of
 * the account. What it gives was read together: after a purchase the bonds
 * are never shown beside the USDC that paid for them.
 */
function ReadDesk({ children }: { children: ReactNode }) {
  const { client, account, snapshot, mode } = usePotosi();
  const sells = sellsHere(client, bondsFromFaucet(mode));
  const [read, setRead] = useState<{ desk: Desk | null; snapshot: Snapshot; account: string } | null>(null);

  useEffect(() => {
    if (client === null || account === null || snapshot === null) return;
    let replaced = false;
    const done = (desk: (old: Desk | null) => Desk | null) => {
      if (!replaced) setRead((old) => ({ desk: desk(old?.account === account ? old.desk : null), snapshot, account }));
    };
    (sells ? client.desk(account) : Promise.resolve(null)).then(
      (desk) => done(() => desk),
      // A failed reading leaves the last one in place.
      () => done((old) => old),
    );
    return () => {
      replaced = true;
    };
  }, [client, account, snapshot, sells]);

  const mine = read !== null && read.account === account ? read : null;
  const value: AtDesk = { desk: mine?.desk ?? null, whole: mine === null ? null : wholeOf(mine.snapshot, mine.desk) };
  return <DeskContext.Provider value={value}>{children}</DeskContext.Provider>;
}

/** What is under it can ask for the desk. One reading serves a place and the sheets over it. */
export function DeskReading({ children }: { children: ReactNode }) {
  return useContext(DeskContext) === null ? <ReadDesk>{children}</ReadDesk> : children;
}

const UNREAD: AtDesk = { desk: null, whole: null };

/** The desk's reading and everything the account has. Under `DeskReading`. */
export const useWhole = (): AtDesk => useContext(DeskContext) ?? UNREAD;

/**
 * The first step of an account without bonds: test USDC, then buying with it;
 * free test bonds only where nobody sells any. `ready` is false until the desk
 * answered, so that no button appears and then changes.
 */
export function useFirstStep(statement: Statement, operations: readonly Activity[] | null): { ready: boolean; step: FirstStep | null; usdc: bigint } {
  const { desk, whole } = useWhole();
  const { left } = useBondSource(operations);
  return { ready: whole !== null, step: whole === null ? null : firstStep(statement, desk, left), usdc: usdcOf(desk) };
}

/** Asks the test USDC's faucet for a thousand: the same request as the one of the buy form. */
export function TestUsdcButton({ visit: { client, account }, usdc, look }: { visit: Visit; usdc: bigint; look: keyof typeof BUTTON }) {
  const { copy, locale } = useCopy();
  const { settle } = usePotosi();
  // The faucet brings the wallet up to an amount. Trying again asks for the same one, so a lost answer gives nothing twice.
  const upTo = useRef<bigint | null>(null);
  const amount = formatWhole(TEST_USDC, locale);
  return (
    <ActionButton
      testId="get-usdc"
      doing={{ title: fill(copy.progress.doing.testUsdc, { usdc: `${amount} ${copy.amount.usdc}` }), steps: ["network"] }}
      look={look}
      explain={(error, text) => (isPotosiError(error) && error.errorName === "FaucetCapReached" ? copy.buy.usdcUsed : text)}
      action={async () => {
        upTo.current ??= usdc + TEST_USDC;
        await client.takeTestUsdc(account.address, upTo.current);
        upTo.current = null;
        await settle();
      }}
    >
      {fill(copy.buy.getUsdc, { amount })}
    </ActionButton>
  );
}

/** The one copper button of an account without bonds, for the step it is at. Nothing when there is no step. */
export function FirstStepButton({ step, visit, usdc, sheet, buyId = "buy-bonds" }: { step: FirstStep | null; visit: Visit; usdc: bigint; sheet: SheetState; buyId?: string }) {
  const { copy } = useCopy();
  if (step === "usdc") return <TestUsdcButton visit={visit} usdc={usdc} look="solid" />;
  if (step === "testBonds") return <TestBondsButton statement={visit.statement} look="solid" />;
  if (step === "buy") {
    return (
      <PlaceButton sheet={sheet} path="/buy" testId={buyId} main lacks={missingOf(visit).deposit === "stopped" ? copy.account.lacks.later : null}>
        <Glyph name="buy" />
        {copy.bonds.buy}
      </PlaceButton>
    );
  }
  return null;
}
