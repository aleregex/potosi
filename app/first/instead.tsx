"use client";

import { useEffect, useRef } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { ACTION_PATH } from "@/app/ui/frame";
import { useFollowing } from "@/app/ui/use-reading";
import { fill, type Copy } from "@/lib/i18n";
import { formatCount, formatMoney, missingFor, type AccountAction, type Missing, type Statement } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { ButtonLink, Caps, Document, Line, Note, Screen, Title } from "./parts";
import { TestBondsButton, useBondSource } from "./test-bonds";
import type { Visit } from "./use-statement";

/** What can be offered: another action, test bonds, or reading the account again. */
type Offer = AccountAction | "testBonds" | "again";

/** Why an action has nothing to do now, in a sentence and one more. */
function reasonFor(t: Copy["instead"], action: AccountAction, lacks: Missing, { owed }: Statement): { title: string; text: string } {
  if (lacks === "stopped") return t.stopped;
  if (lacks === "allTaken" && owed === 0n) return t.get.tooFew;
  const known: Partial<Record<Missing, { title: string; text: string }>> = t[action];
  return known[lacks]!;
}

/** What helps, the most useful first. */
function offersFor(action: AccountAction, lacks: Missing, { owed, kept, returnable }: Statement, missing: Record<AccountAction, Missing | null>): Offer[] {
  const back: Offer[] = owed > 0n && returnable > 0n ? ["giveBack"] : [];
  const get: Offer[] = missing.get === null ? ["get"] : [];
  const withdraw: Offer[] = missing.withdraw === null ? ["withdraw"] : [];
  switch (lacks) {
    case "stopped":
      return [...back, "again"];
    case "price":
      return ["again", ...back];
    case "bonds":
      return ["testBonds"];
    case "allDeposited":
      return [...[...get, ...back, ...withdraw].slice(0, 1), "testBonds"];
    case "allTaken":
      return [...back, "testBonds"];
    case "dollars":
      return kept > 0n || missing.get === null ? [...withdraw, ...get] : ["deposit"];
    case "dollarsInWallet":
      return ["again"];
    case "giveBack":
      return ["giveBack"];
    case "deposit":
      return action === "get" ? ["testBonds"] : ["deposit"];
  }
}

/**
 * The screen of an action while there is nothing to do on it: what is missing,
 * and the way to change that as a button. As soon as the account changes, the
 * action's own form takes its place.
 */
export function Instead({ action, lacks, visit: { account, statement } }: { action: AccountAction; lacks: Missing; visit: Visit }) {
  const { copy, locale } = useCopy();
  const { settle } = usePotosi();
  const operations = useFollowing(async (reader, address) => (address === null ? null : reader.activityOf(address)));
  const source = useBondSource(operations.data?.items ?? null);
  const t = copy.instead;
  const { title, text } = reasonFor(t, action, lacks, statement);
  const asked = offersFor(action, lacks, statement, missingFor(statement, account.position.state));
  const offers = asked.filter((offer) => offer !== "testBonds" || source.left);
  const money = (value: bigint) => formatMoney(value, locale);

  return (
    <Screen
      back="/account"
      place={action}
      intro={
        <>
          <Title>{title}</Title>
          <p className="text-[16px] leading-[1.45] text-muted lg:text-[clamp(17px,0.95vw,19px)] lg:text-pretty" data-testid={`instead-${action}`} data-lacks={lacks}>
            {fill(text, { owed: money(statement.owed) })}
          </p>
        </>
      }
      actions={
        <>
          {offers.map((offer, index) => {
            const look = index === 0 ? "primary" : "outlined";
            if (offer === "testBonds") return <TestBondsButton key={offer} statement={statement} look={look} />;
            if (offer === "again") {
              return (
                <ActionButton key={offer} testId="check-again" look={look} action={settle}>
                  {t.again}
                </ActionButton>
              );
            }
            return (
              <ButtonLink key={offer} href={ACTION_PATH[offer]} look={look} testId={`instead-go-${offer}`}>
                {copy.account.actions[offer]}
              </ButtonLink>
            );
          })}
          {offers.length > 0 ? null : (
            <ButtonLink href="/account" look="primary" testId="back-to-account">
              {copy.receipt.back}
            </ButtonLink>
          )}
          {asked.includes("testBonds") ? <Note>{source.text}</Note> : null}
        </>
      }
    >
      <Document gap="gap-2">
        <Caps as="h2">{copy.account.title}</Caps>
        <Line label={copy.account.figures.wallet} testId="instead-wallet">
          {formatCount(statement.wallet, locale)}
        </Line>
        <Line label={copy.account.figures.kept} testId="instead-kept">
          {formatCount(statement.kept, locale)}
        </Line>
        <Line label={copy.account.figures.owed} testId="instead-owed">
          {money(statement.owed)}
        </Line>
        <Line label={copy.account.figures.available} testId="instead-available">
          {money(statement.available)}
        </Line>
      </Document>
      {lacks === "dollarsInWallet" ? (
        <Document>
          <Caps as="h2">{t.address}</Caps>
          <p className="code break-all" data-testid="wallet-address">
            {account.address}
          </p>
        </Document>
      ) : null}
    </Screen>
  );
}

/**
 * When what was missing arrives, the button that brought it goes away with its
 * screen: the keyboard goes on from the main one of the form in its place.
 */
export function useHandOver(waiting: boolean, testId: string): void {
  const waited = useRef(false);
  useEffect(() => {
    if (waited.current && !waiting && document.activeElement === document.body) {
      document.querySelector<HTMLElement>(`[data-testid=${testId}]`)?.focus({ preventScroll: true });
    }
    waited.current = waiting;
  }, [waiting, testId]);
}
