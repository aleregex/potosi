"use client";

import { use } from "react";
import { useCopy } from "@/app/copy";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { formatWhen } from "@/lib/potosi";
import { useFigures } from "./figures";
import { ButtonLink, Caps, Document, Entries, Figure, Hairline, INLINE_LINK, Lead, Line, Screen, Stamp, Title, Waiting } from "./parts";
import { useVisit } from "./use-statement";

/** The things an account does on these screens, each with its receipt: where it belongs, and whether it reached the wallet or left it. */
const SHOWN = {
  buy: { place: "bonds", inBonds: true, toWallet: true, title: "boughtTitle", did: "bought" },
  deposit: { place: "bonds", inBonds: true, toWallet: false, title: "depositedTitle", did: "deposited" },
  mint: { place: "dollars", inBonds: false, toWallet: true, title: "title", did: "took" },
  repay: { place: "dollars", inBonds: false, toWallet: false, title: "returnedTitle", did: "returned" },
  withdraw: { place: "bonds", inBonds: true, toWallet: true, title: "withdrawnTitle", did: "withdrawn" },
} as const;
const isShown = (kind: string): kind is keyof typeof SHOWN => Object.hasOwn(SHOWN, kind);

/** Characters of an amount that fit beside the stamp on a phone. Bonds that were bought come with up to seven decimals. */
const ROOM_BY_STAMP = 14;

/** Screen 3: proof of one operation, found again by its transaction. */
export function ReceiptScreen({ params }: { params: Promise<{ hash: string }> }) {
  const { hash } = use(params);
  const { copy, locale } = useCopy();
  const { money, bonds, exactMoney, exactBonds, usdc } = useFigures();
  const visit = useVisit();
  const operations = useFollowing(async (client, account) => (account === null ? null : client.activityOf(account)));
  if (visit === null || (operations.data === null && !operations.failed)) return <Waiting place="account" />;
  const t = copy.receipt;
  const { statement } = visit;
  const operation = operations.data?.items.find((item) => item.hash === hash && isShown(item.kind));
  const back = (
    <ButtonLink href="/account" look="primary" testId="back-to-account">
      {t.back}
    </ButtonLink>
  );
  if (operation === undefined || operation.amount === null || !isShown(operation.kind)) {
    return (
      <Screen
        intro={
          <>
            <Title>{copy.meta.receipt}</Title>
            <p className="text-[15px]" data-testid="receipt-missing">
              {operations.data === null ? copy.account.noOperations : t.missing}
            </p>
          </>
        }
        actions={back}
      />
    );
  }
  const { place, inBonds, toWallet, title, did } = SHOWN[operation.kind];
  const amount = inBonds ? exactBonds(operation.amount) : exactMoney(operation.amount);
  // Of what is true of the account now, a receipt says only what its own operation did.
  const isLast = operations.data!.items[0] === operation;
  const settled = operation.kind === "repay" && isLast && statement.owed === 0n;
  const allBack = operation.kind === "withdraw" && isLast && statement.owed === 0n && statement.kept === 0n;
  // Bought from none, as on the first step of /start: the second one, which deposits them, comes next.
  const firstBonds = operation.kind === "buy" && isLast && statement.owed === 0n && statement.kept === 0n && statement.wallet === operation.amount;
  return (
    <Screen
      place={place}
      intro={
        <>
          <Title>{settled ? t.returnedAllTitle : fill(t[title], { amount: operation.kind === "buy" ? bonds(operation.amount) : amount })}</Title>
          {operation.kind === "mint" ? <Lead>{t.yours}</Lead> : null}
          {settled && statement.kept > 0n ? <Lead testId="receipt-free">{fill(t.free, { bonds: bonds(statement.kept) })}</Lead> : null}
        </>
      }
      actions={
        firstBonds ? (
          <>
            <ButtonLink href="/start" look="primary" testId="receipt-next">
              {t.next}
            </ButtonLink>
            <ButtonLink href="/account" look="link" testId="back-to-account">
              {t.back}
            </ButtonLink>
          </>
        ) : settled && statement.kept > 0n ? (
          <>
            <ButtonLink href="/withdraw" look="primary" testId="receipt-withdraw">
              {t.withdraw}
            </ButtonLink>
            <ButtonLink href="/account" look="link" testId="back-to-account">
              {t.back}
            </ButtonLink>
          </>
        ) : (
          <>
            {back}
            {allBack && statement.bonds > 0n ? (
              <ButtonLink href="/free" look="link" testId="go-free">
                {t.trap}
              </ButtonLink>
            ) : null}
          </>
        )
      }
    >
      <Document gap="gap-2.5" testId="receipt">
        <Caps as="h2">{t.label}</Caps>
        <Stamp tone="positive" low={amount.length > ROOM_BY_STAMP}>{toWallet ? t.delivered : t.received}</Stamp>
        <Entries
          rows={[
            { label: t[did], value: <Figure>{amount}</Figure>, testId: "receipt-amount" },
            ...(operation.kind === "buy" && operation.other !== null ? [{ label: t.paid, value: <Figure>{usdc(operation.other)}</Figure>, testId: "receipt-paid" }] : []),
            { label: toWallet ? t.to : t.from, value: t.wallet },
            { label: t.date, value: formatWhen(operation.time, operations.data!.now, locale), testId: "receipt-date" },
          ]}
        />
        <Hairline className="" />
        {operation.explorerUrl === null ? (
          <p className="text-[13px] text-muted">{t.simulated}</p>
        ) : (
          <a href={operation.explorerUrl} target="_blank" rel="noreferrer" className={`text-[13px] ${INLINE_LINK}`} data-testid="receipt-link">
            {t.see}
          </a>
        )}
      </Document>
      <Document>
        <Caps as="h2">{t.account}</Caps>
        <Line label={t.kept} testId="receipt-kept">
          {bonds(statement.kept)}
        </Line>
        {statement.keptValue === 0n ? null : <p className="text-[13px] text-positive">{t.keptNote}</p>}
        <Hairline />
        <Line label={t.owed} testId="receipt-owed">
          {money(statement.owed)}
        </Line>
      </Document>
    </Screen>
  );
}
