"use client";

import { use } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { HOME, useCameFrom } from "@/app/ui/places";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { addressEnds, formatWhen } from "@/lib/potosi";
import { NETWORK_ACCOUNT } from "@/lib/potosi/accounts";
import { useFigures } from "./figures";
import { WITH_RECEIPT, hasReceipt } from "./operations";
import { ButtonLink, Document, Ending, Fold, Folds, Lead, Line, NetworkLink, Screen, Stamp, Title, Waiting } from "./parts";
import { useInSheet } from "./sheet";
import { TellAuthor } from "./tell-author";
import { useVisit } from "./use-statement";

/** The things an account does on these screens, each with its receipt: what it counts, and whether it reached the wallet or left it. */
const SHOWN = {
  faucet: { inBonds: true, toWallet: true, title: "givenTitle", did: "given" },
  sell: { inBonds: true, toWallet: false, title: "soldTitle", did: "sold" },
  buy: { inBonds: true, toWallet: true, title: "boughtTitle", did: "bought" },
  deposit: { inBonds: true, toWallet: false, title: "depositedTitle", did: "deposited" },
  mint: { inBonds: false, toWallet: true, title: "title", did: "took" },
  pay: { inBonds: false, toWallet: false, title: "sentTitle", did: "sent" },
  send: { inBonds: false, toWallet: false, title: "sentTitle", did: "sent" },
  receive: { inBonds: false, toWallet: true, title: "receivedTitle", did: "arrived" },
  repay: { inBonds: false, toWallet: false, title: "returnedTitle", did: "returned" },
  withdraw: { inBonds: true, toWallet: true, title: "withdrawnTitle", did: "withdrawn" },
  redeem: { inBonds: false, toWallet: true, title: "swappedTitle", did: "swapped" },
} as const satisfies Record<(typeof WITH_RECEIPT)[number], object>;

/** Screen 3: proof of one operation, found again by its transaction. */
export function ReceiptScreen({ params }: { params: Promise<{ hash: string }> }) {
  return <Receipt hash={use(params).hash} />;
}

/** The same in a sheet, right after the operation: three lines at most, and the way on closes it. */
export function Receipt({ hash }: { hash: string }) {
  const inSheet = useInSheet() !== null;
  const { mode } = usePotosi();
  const room = useCameFrom();
  const { copy, locale } = useCopy();
  const { money, bonds, exactMoney, exactBonds, usdc, shortMoney, shortBonds, shortUsdc } = useFigures();
  const visit = useVisit();
  const operations = useFollowing(async (client, account) => (account === null ? null : client.activityOf(account)));
  if (visit === null || (operations.data === null && !operations.failed)) return <Waiting />;
  const t = copy.receipt;
  // What it writes says that it was done on testnet, by an account that the network knows. Of the simulation that would not be true.
  const tells = mode === "testnet" && NETWORK_ACCOUNT.test(visit.account.address);
  const { statement } = visit;
  const operation = operations.data?.items.find((item) => item.hash === hash && hasReceipt(item.kind));
  const back = (look: "primary" | "outlined") => (
    <ButtonLink href={inSheet ? room : HOME} look={look} testId="back-to-account">
      {inSheet ? t.done : t.back}
    </ButtonLink>
  );
  if (operation === undefined || operation.amount === null || !hasReceipt(operation.kind)) {
    return (
      <Screen
        intro={
          <>
            <Title>{copy.meta.receipt}</Title>
            <p className="text-body" data-testid="receipt-missing">
              {operations.data === null ? copy.account.noOperations : t.missing}
            </p>
          </>
        }
        actions={back("primary")}
      />
    );
  }
  const { inBonds, toWallet, title, did } = SHOWN[operation.kind];
  const amount = (inBonds ? shortBonds : shortMoney)(operation.amount);
  /** Every digit of it, for whoever points at the figure. */
  const whole = (inBonds ? exactBonds : exactMoney)(operation.amount);
  // Of what is true of the account now, a receipt says only what its own operation did.
  const isLast = operations.data!.items[0] === operation;
  const settled = operation.kind === "repay" && isLast && statement.owed === 0n;
  const allBack = operation.kind === "withdraw" && isLast && statement.owed === 0n && statement.kept === 0n;
  // A purchase deposits what it bought right after. When that did not happen the bonds are still in the wallet.
  const waiting = operation.kind === "buy" && isLast && statement.wallet >= operation.amount;
  const next = operations.data!.items[operations.data!.items.indexOf(operation) - 1];
  const deposited = operation.kind === "buy" && next?.kind === "deposit" && next.amount === operation.amount;
  // A sale of bonds that were set aside releases them first. One of bonds from the wallet leaves those set aside as they were.
  const released = operation.kind === "sell" && operations.data!.items[operations.data!.items.indexOf(operation) + 1]?.kind === "withdraw";
  // Of the account now, a receipt in the sheet says something only right after its operation.
  const recent = isLast || (deposited && operations.data!.items[1] === operation);
  const { party } = operation;
  const paid =
    party !== undefined
      ? { label: operation.kind === "receive" ? t.fromWhom : t.toWhom, value: addressEnds(party), testId: "receipt-party", whole: party }
      : operation.other === null
      ? null
      : operation.kind === "buy"
        ? { label: t.paid, value: shortUsdc(operation.other), testId: "receipt-paid", whole: usdc(operation.other) }
        : operation.kind === "sell"
          ? { label: t.got, value: money(operation.other), testId: "receipt-got" }
          : operation.kind === "redeem"
            ? { label: t.given, value: bonds(operation.other), testId: "receipt-got" }
            : null;
  const date = { label: t.date, value: formatWhen(operation.time, operations.data!.now, locale), testId: "receipt-date" };
  const kept = { label: t.kept, value: bonds(statement.kept), testId: "receipt-kept" };
  const owed = { label: t.owed, value: money(statement.owed), testId: "receipt-owed" };
  const dollars = { label: t.inWallet, value: money(visit.account.balances.ptsi), testId: "receipt-dollars" };
  // The figure and two lines under it: what else moved, and what changed with it.
  const after = !recent ? [date] : operation.kind === "mint" ? [owed, dollars] : operation.kind === "pay" ? [owed] : operation.kind === "repay" ? [owed, kept] : (operation.kind === "sell" && !released) || operation.kind === "redeem" || operation.kind === "send" || operation.kind === "receive" ? [dollars] : [kept];
  const lines: Array<{ label: string; value: string; testId: string; whole?: string }> = [...(paid === null ? [] : [paid]), ...after].slice(0, 2);
  const told = new Set(lines.map(({ testId }) => testId));
  const network =
    operation.explorerUrl === null ? null : (
      <NetworkLink href={operation.explorerUrl} testId="receipt-link" fits={inSheet}>
        {t.see}
      </NetworkLink>
    );
  return (
    <Screen
      intro={
        <>
          <Ending mark="done">{settled ? t.returnedAllTitle : allBack && statement.bonds > 0n ? t.allFreeTitle : t[title]}</Ending>
          <div className={inSheet ? "flex flex-col gap-2 empty:hidden" : "contents"}>
            {deposited ? <Lead testId="receipt-deposited">{t.earning}</Lead> : waiting ? <Lead testId="receipt-waiting">{t.notDeposited}</Lead> : null}
            {settled && statement.kept > 0n ? <Lead testId="receipt-free">{fill(t.free, { bonds: bonds(statement.kept) })}</Lead> : null}
          </div>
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
          {inSheet ? (
            // Closing is no action of money: its button is the size of its word, beside where to check the operation.
            <div className="flex items-center justify-between gap-4">
              {network ?? <p className="text-note leading-[1.4] text-muted">{t.simulated}</p>}
              <div className="min-w-28 shrink-0">{back("outlined")}</div>
            </div>
          ) : (
            <>
              {back(waiting || (settled && statement.kept > 0n) ? "outlined" : "primary")}
              {network}
            </>
          )}
          {allBack && statement.bonds > 0n ? (
            <>
              {/* The end of the way through: borrowed, given back and the bonds free again. */}
              {tells ? <TellAuthor account={visit.account.address} button /> : null}
              <ButtonLink href="/free" look="quiet" testId="go-free">
                {t.trap}
              </ButtonLink>
            </>
          ) : null}
        </>
      }
    >
      <Document gap="gap-3" testId="receipt" hash={hash} flat>
        <div className="flex items-end justify-between gap-3">
          <p className="min-w-0">
            {/* In a sheet the headline has just said it. */}
            <span className={inSheet ? "sr-only" : "block text-small text-muted"}>{t[did]}</span>
            <span className="numeric block break-words text-[34px] font-semibold leading-[1.15] tracking-[-0.02em]" data-testid="receipt-amount" title={whole === amount ? undefined : whole}>
              {amount}
            </span>
          </p>
          {inSheet ? null : <Stamp tone="positive">{toWallet ? t.delivered : t.received}</Stamp>}
        </div>
        <div className="flex flex-col gap-2 border-t border-line pt-3">
          {lines.map(({ label, value, testId, whole: exact }) => (
            <Line key={testId} label={label} testId={testId} title={exact === value ? undefined : exact}>
              {value}
            </Line>
          ))}
        </div>
        {operation.explorerUrl === null && !inSheet ? <p className="text-note text-muted">{t.simulated}</p> : null}
      </Document>
      {inSheet ? null : (
        <Folds>
          <Fold title={t.account} testId="receipt-more">
            {[date, kept, owed, dollars]
              .filter(({ testId }) => !told.has(testId))
              .map(({ label, value, testId }) => (
                <Line key={testId} label={label} testId={testId}>
                  {value}
                </Line>
              ))}
            <Line label={toWallet ? t.to : t.from} figure="font-sans font-medium">
              {t.wallet}
            </Line>
            {statement.keptValue === 0n ? null : <p className="text-note text-positive">{t.keptNote}</p>}
            {operation.kind === "mint" ? <p>{t.yours}</p> : null}
          </Fold>
        </Folds>
      )}
    </Screen>
  );
}
