"use client";

import { use } from "react";
import { useCopy } from "@/app/copy";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { formatWhen } from "@/lib/potosi";
import { useFigures } from "./figures";
import { WITH_RECEIPT, hasReceipt } from "./operations";
import { ButtonLink, Caps, Document, Entries, Figure, Hairline, Lead, Line, NetworkLink, Screen, Stamp, Title, Waiting } from "./parts";
import { useInSheet } from "./sheet";
import { useVisit } from "./use-statement";

/** The things an account does on these screens, each with its receipt: what it counts, and whether it reached the wallet or left it. */
const SHOWN = {
  faucet: { inBonds: true, toWallet: true, title: "givenTitle", did: "given" },
  sell: { inBonds: true, toWallet: false, title: "soldTitle", did: "sold" },
  buy: { inBonds: true, toWallet: true, title: "boughtTitle", did: "bought" },
  deposit: { inBonds: true, toWallet: false, title: "depositedTitle", did: "deposited" },
  mint: { inBonds: false, toWallet: true, title: "title", did: "took" },
  repay: { inBonds: false, toWallet: false, title: "returnedTitle", did: "returned" },
  withdraw: { inBonds: true, toWallet: true, title: "withdrawnTitle", did: "withdrawn" },
  redeem: { inBonds: false, toWallet: true, title: "swappedTitle", did: "swapped" },
} as const satisfies Record<(typeof WITH_RECEIPT)[number], object>;

/** Characters of an amount that fit beside the stamp on a phone. Bonds that were bought come with up to seven decimals. */
const ROOM_BY_STAMP = 14;

/** Screen 3: proof of one operation, found again by its transaction. */
export function ReceiptScreen({ params }: { params: Promise<{ hash: string }> }) {
  return <Receipt hash={use(params).hash} />;
}

/** The same in a sheet, right after the operation: three lines at most, and the way on closes it. */
export function Receipt({ hash }: { hash: string }) {
  const inSheet = useInSheet() !== null;
  const { copy, locale } = useCopy();
  const { money, bonds, exactMoney, exactBonds, usdc } = useFigures();
  const visit = useVisit();
  const operations = useFollowing(async (client, account) => (account === null ? null : client.activityOf(account)));
  if (visit === null || (operations.data === null && !operations.failed)) return <Waiting />;
  const t = copy.receipt;
  const { statement } = visit;
  const operation = operations.data?.items.find((item) => item.hash === hash && hasReceipt(item.kind));
  const back = (look: "primary" | "outlined") => (
    <ButtonLink href="/account" look={look} testId="back-to-account">
      {inSheet ? t.done : t.back}
    </ButtonLink>
  );
  if (operation === undefined || operation.amount === null || !hasReceipt(operation.kind)) {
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
        actions={back("primary")}
      />
    );
  }
  const { inBonds, toWallet, title, did } = SHOWN[operation.kind];
  const amount = inBonds ? exactBonds(operation.amount) : exactMoney(operation.amount);
  // Of what is true of the account now, a receipt says only what its own operation did.
  const isLast = operations.data!.items[0] === operation;
  const settled = operation.kind === "repay" && isLast && statement.owed === 0n;
  const allBack = operation.kind === "withdraw" && isLast && statement.owed === 0n && statement.kept === 0n;
  // A purchase deposits what it bought right after. When that did not happen the bonds are still in the wallet.
  const waiting = operation.kind === "buy" && isLast && statement.wallet >= operation.amount;
  const next = operations.data!.items[operations.data!.items.indexOf(operation) - 1];
  const deposited = operation.kind === "buy" && next?.kind === "deposit" && next.amount === operation.amount;
  // Of the account now, a receipt in the sheet says something only right after its operation.
  const recent = isLast || (deposited && operations.data!.items[1] === operation);
  const own = [
    { label: t[did], value: amount, testId: "receipt-amount" },
    ...(operation.kind === "buy" && operation.other !== null ? [{ label: t.paid, value: usdc(operation.other), testId: "receipt-paid" }] : []),
    ...(operation.kind === "sell" && operation.other !== null ? [{ label: t.got, value: money(operation.other), testId: "receipt-got" }] : []),
    ...(operation.kind === "redeem" && operation.other !== null ? [{ label: t.given, value: bonds(operation.other), testId: "receipt-got" }] : []),
  ];
  const date = { label: t.date, value: formatWhen(operation.time, operations.data!.now, locale), testId: "receipt-date" };
  const kept = { label: t.kept, value: bonds(statement.kept), testId: "receipt-kept" };
  const owed = { label: t.owed, value: money(statement.owed), testId: "receipt-owed" };
  const dollars = { label: t.inWallet, value: money(visit.account.balances.ptsi), testId: "receipt-dollars" };
  const short = [...own, ...(!recent ? [date] : operation.kind === "mint" ? [owed, dollars] : operation.kind === "repay" ? [owed, kept] : operation.kind === "redeem" ? [dollars] : [kept])];
  return (
    <Screen
      intro={
        <>
          <Title>{settled ? t.returnedAllTitle : fill(t[title], { amount: operation.kind === "buy" || operation.kind === "sell" ? bonds(operation.amount) : amount })}</Title>
          {operation.kind === "mint" && !inSheet ? <Lead>{t.yours}</Lead> : null}
          {deposited ? <Lead testId="receipt-deposited">{t.earning}</Lead> : waiting ? <Lead testId="receipt-waiting">{t.notDeposited}</Lead> : null}
          {settled && statement.kept > 0n ? <Lead testId="receipt-free">{fill(t.free, { bonds: bonds(statement.kept) })}</Lead> : null}
        </>
      }
      actions={
        <>
          {waiting ? (
            <ButtonLink href="/deposit" look="primary" testId="receipt-next">
              {t.next}
            </ButtonLink>
          ) : null}
          {settled && statement.kept > 0n ? (
            <ButtonLink href="/withdraw" look="primary" testId="receipt-withdraw">
              {t.withdraw}
            </ButtonLink>
          ) : null}
          {back(waiting || (settled && statement.kept > 0n) ? "outlined" : "primary")}
          {operation.explorerUrl === null ? null : (
            <NetworkLink href={operation.explorerUrl} testId="receipt-link">
              {t.see}
            </NetworkLink>
          )}
          {allBack && statement.bonds > 0n ? (
            <ButtonLink href="/free" look="quiet" testId="go-free">
              {t.trap}
            </ButtonLink>
          ) : null}
        </>
      }
    >
      {inSheet ? (
        <Document gap="gap-2" testId="receipt" hash={hash} flat>
          {short.map(({ label, value, testId }) => (
            <Line key={testId} label={label} testId={testId}>
              {value}
            </Line>
          ))}
          {operation.explorerUrl === null ? <p className="text-[13px] text-muted">{t.simulated}</p> : null}
        </Document>
      ) : (
        <>
          <Document gap="gap-2.5" testId="receipt" hash={hash}>
            <Caps as="h2">{t.label}</Caps>
            <Stamp tone="positive" low={amount.length > ROOM_BY_STAMP}>{toWallet ? t.delivered : t.received}</Stamp>
            <Entries
              rows={[
                ...own.map((row) => ({ ...row, value: <Figure>{row.value}</Figure> })),
                { label: toWallet ? t.to : t.from, value: t.wallet },
                date,
              ]}
            />
            {operation.explorerUrl === null ? (
              <>
                <Hairline className="" />
                <p className="text-[13px] text-muted">{t.simulated}</p>
              </>
            ) : null}
          </Document>
          <Document>
            <Caps as="h2">{t.account}</Caps>
            <Line label={kept.label} testId={kept.testId}>
              {kept.value}
            </Line>
            {statement.keptValue === 0n ? null : <p className="text-[13px] text-positive">{t.keptNote}</p>}
            <Hairline />
            <Line label={owed.label} testId={owed.testId}>
              {owed.value}
            </Line>
            <Line label={dollars.label} testId={dollars.testId}>
              {dollars.value}
            </Line>
          </Document>
        </>
      )}
    </Screen>
  );
}
