"use client";

import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { ACTION_PATH } from "@/app/ui/frame";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import type { AccountAction, Missing } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { useFigures } from "./figures";
import { offersFor, reasonFor, type Offer } from "./instead";
import { missingOf } from "./missing";
import { ButtonLink } from "./parts";
import { TestBondsButton, sellsHere, useBondSource } from "./test-bonds";
import type { Visit } from "./use-statement";

/** Over a form that cannot be used yet: one line that says what is missing, and one button that leads there. */
export function First({ lacks, text, children }: { lacks: string; text: ReactNode; children?: ReactNode }) {
  return (
    <div data-testid="first" data-lacks={lacks} className="flex flex-col gap-3">
      <p className="text-[16px] leading-[1.4]" data-testid="first-text">
        {text}
      </p>
      {children}
    </div>
  );
}

/** The most useful of the offers, as a button. Bonds are bought where they are sold, and else come from the faucet. */
export function Way({ offers, visit }: { offers: Offer[]; visit: Visit }) {
  const { copy } = useCopy();
  const { client, settle } = usePotosi();
  const operations = useFollowing(async (reader, address) => (address === null ? null : reader.activityOf(address)));
  const source = useBondSource(operations.data?.items ?? null);
  const { statement } = visit;
  const sells = sellsHere(client, source.faucet);
  // Without bonds anywhere there are none to deposit either.
  const wanted = offers.map((offer) => (offer === "deposit" && statement.bonds === 0n ? "testBonds" : offer));
  const offer = wanted.find((one) => one !== "testBonds" || sells || source.left);
  if (offer === undefined) return <p className="text-[14px] text-muted">{source.text}</p>;
  if (offer === "again") {
    return (
      <ActionButton testId="check-again" action={settle}>
        {copy.instead.again}
      </ActionButton>
    );
  }
  if (offer === "testBonds") {
    return sells ? (
      <ButtonLink href="/buy" look="primary" testId="first-go-buy">
        {statement.bonds === 0n ? copy.instead.buyFirst : copy.account.buyMore}
      </ButtonLink>
    ) : (
      <TestBondsButton statement={statement} look="primary" />
    );
  }
  return (
    <ButtonLink href={ACTION_PATH[offer]} look="primary" testId={`first-go-${offer}`}>
      {copy.account.actions[offer]}
    </ButtonLink>
  );
}

/** The same for the four things an account does with its bonds and its dollars. */
export function FirstFor({ action, lacks, visit }: { action: AccountAction; lacks: Missing; visit: Visit }) {
  const { copy } = useCopy();
  const { money } = useFigures();
  const { statement, account } = visit;
  const t = copy.instead;
  const text = action === "withdraw" && lacks === "giveBack" ? fill(t.backing, { owed: money(statement.owed) }) : reasonFor(t, action, lacks, statement).title;
  const offers = offersFor(action, lacks, statement, missingOf(visit));
  return (
    <First lacks={lacks} text={text}>
      {lacks === "dollarsInWallet" ? (
        <p className="text-[14px] text-muted">
          {t.sendHere}{" "}
          <span className="code break-all text-ink" data-testid="wallet-address">
            {account.address}
          </span>
        </p>
      ) : null}
      {/* Who owes nothing goes on to taking dollars, if that can be done. */}
      <Way offers={lacks === "dollars" && offers.includes("get") ? ["get"] : offers} visit={visit} />
    </First>
  );
}
