"use client";

import { use } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Glyph } from "@/app/ui/icons";
import { HOME, useCameFrom } from "@/app/ui/places";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { addressEnds, capabilitiesOf, formatWhen, walletWorth } from "@/lib/potosi";
import { NETWORK_ACCOUNT } from "@/lib/potosi/accounts";
import { CENT, useFigures } from "./figures";
import { WITH_RECEIPT, hasReceipt } from "./operations";
import { ButtonLink, Document, BigFigure, Ending, Fold, Folds, Lead, Line, Rows, Screen, Stamp, Title, Waiting } from "./parts";
import { useInSheet } from "./sheet";
import { Outcome } from "./shell";
import { TellAuthor } from "./tell-author";
import { useCopied } from "./use-copied";
import { useMemoOf } from "./use-send";
import { useVisit } from "./use-statement";

/** The things an account does on these screens, each with its receipt: what it counts, and whether it reached the wallet or left it. */
const SHOWN = {
  faucet: { inBonds: true, toWallet: true, did: "given" },
  sell: { inBonds: true, toWallet: false, did: "sold" },
  buy: { inBonds: true, toWallet: true, did: "bought" },
  deposit: { inBonds: true, toWallet: false, did: "deposited" },
  mint: { inBonds: false, toWallet: true, did: "took" },
  pay: { inBonds: false, toWallet: false, did: "sent" },
  send: { inBonds: false, toWallet: false, did: "sent" },
  receive: { inBonds: false, toWallet: true, did: "arrived" },
  repay: { inBonds: false, toWallet: false, did: "returned" },
  withdraw: { inBonds: true, toWallet: true, did: "withdrawn" },
  redeem: { inBonds: false, toWallet: true, did: "swapped" },
  sell_usdc: { inBonds: true, toWallet: false, did: "sold" },
  to_usdc: { inBonds: false, toWallet: false, did: "swapped" },
  to_ptsi: { inBonds: false, toWallet: false, did: "swapped" },
} as const satisfies Record<(typeof WITH_RECEIPT)[number], object>;

/** Screen 3: proof of one operation, found again by its transaction. */
export function ReceiptScreen({ params }: { params: Promise<{ hash: string }> }) {
  return <Receipt hash={use(params).hash} />;
}

/** The same in a sheet, right after the operation: what happened, what the account has now, and where to check it. */
export function Receipt({ hash }: { hash: string }) {
  const inSheet = useInSheet() !== null;
  const { mode } = usePotosi();
  const room = useCameFrom();
  const { copy, locale } = useCopy();
  const { money, bonds, exactMoney, exactBonds, usdc, shortMoney, shortBonds, shortUsdc } = useFigures();
  const visit = useVisit();
  const memoOf = useMemoOf();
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
  const { inBonds, toWallet, did } = SHOWN[operation.kind];
  const amount = (inBonds ? shortBonds : operation.kind === "to_ptsi" ? shortUsdc : shortMoney)(operation.amount);
  /** Every digit of it, for whoever points at the figure. */
  const whole = (inBonds ? exactBonds : operation.kind === "to_ptsi" ? usdc : exactMoney)(operation.amount);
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
  // There, borrowing is what locks the bonds: locking them by hand is never the next thing to do.
  const borrows = capabilitiesOf(mode).ptsiExchange;
  // The way through on mainnet goes on from here: what was borrowed becomes USDC, and USDC goes to a bank.
  const onward =
    !isLast || !borrows
      ? null
      : (operation.kind === "deposit" || waiting) && statement.available >= CENT
        ? { href: "/get", text: copy.exchange.home.borrow }
        // The rest opens only over a place.
        : !inSheet
          ? null
          : operation.kind === "mint" && visit.account.balances.ptsi >= CENT
          ? { href: "/convert", text: copy.exchange.to_usdc.title }
          : operation.kind === "to_usdc"
            ? { href: "/send/local", text: copy.exchange.home.bank }
            : null;
  const { party } = operation;
  const paid =
    party !== undefined
      ? { label: operation.kind === "receive" ? t.fromWhom : t.toWhom, value: addressEnds(party), testId: "receipt-party", whole: party }
      : operation.other === null
      ? null
      : operation.kind === "buy"
        ? { label: t.paid, value: shortUsdc(operation.other), testId: "receipt-paid", whole: usdc(operation.other) }
        : operation.kind === "sell_usdc" || operation.kind === "to_usdc"
          ? { label: t.arrived, value: shortUsdc(operation.other), testId: "receipt-got", whole: usdc(operation.other) }
        : operation.kind === "to_ptsi"
          ? { label: t.arrived, value: shortMoney(operation.other), testId: "receipt-got", whole: exactMoney(operation.other) }
        : operation.kind === "sell"
          ? { label: t.got, value: money(operation.other), testId: "receipt-got" }
          : operation.kind === "redeem"
            ? { label: t.given, value: bonds(operation.other), testId: "receipt-got" }
            : null;
  const date = { label: t.date, value: formatWhen(operation.time, operations.data!.now, locale), testId: "receipt-date" };
  const kept = { label: t.kept, value: bonds(statement.kept), testId: "receipt-kept" };
  const owed = { label: t.owed, value: money(statement.owed), testId: "receipt-owed" };
  const dollars = { label: t.inWallet, value: money(visit.account.standing ? walletWorth(visit.account.balances, visit.price) : visit.account.balances.ptsi), testId: "receipt-dollars" };
  // What else moved, and what the account has after it. An older receipt has its date instead.
  const now = [
    ...(statement.kept > 0n || inBonds ? [kept] : []),
    dollars,
    ...(visit.account.standing && visit.account.standing.usdc > 0n ? [{ label: copy.money.parts.usdc, value: shortUsdc(visit.account.standing.usdc), testId: "receipt-usdc" }] : []),
    ...(statement.owed > 0n || operation.kind === "repay" || operation.kind === "pay" ? [owed] : []),
  ];
  const memo = memoOf(operation);
  const lines: Array<{ label: string; value: string; testId: string; whole?: string; words?: boolean }> = [...(paid === null ? [] : [paid]), ...(memo === null ? [] : [{ label: t.memo, value: memo, testId: "receipt-memo", words: true }]), ...(recent ? now : [date])];
  const told = new Set(lines.map(({ testId }) => testId));
  const figure = (
    <p className="flex min-w-0 flex-col gap-2">
      <span className="text-small text-muted">{t[did]}</span>
      <BigFigure testId="receipt-amount" title={whole === amount ? undefined : whole}>
        {amount}
      </BigFigure>
    </p>
  );
  const notes = (
    <div className={inSheet ? "flex flex-col gap-2 empty:hidden" : "contents"}>
      {deposited ? <Lead testId="receipt-deposited">{t.earning}</Lead> : waiting ? <Lead testId="receipt-waiting">{t.notDeposited}</Lead> : null}
      {settled && statement.kept > 0n ? <Lead testId="receipt-free">{fill(t.free, { bonds: bonds(statement.kept) })}</Lead> : null}
    </div>
  );
  return (
    <Screen
      intro={
        <>
          <Ending mark="done">{t.title}</Ending>
          {inSheet ? null : notes}
        </>
      }
      actions={
        <>
          {waiting && !borrows ? (
            <ButtonLink href="/deposit" look="primary" testId="receipt-next">
              {t.next}
            </ButtonLink>
          ) : null}
          {onward === null ? null : (
            <ButtonLink href={onward.href} look="primary" testId="receipt-onward">
              {onward.text}
            </ButtonLink>
          )}
          {settled && statement.kept > 0n ? (
            <ButtonLink href="/withdraw" look="primary" testId="receipt-withdraw">
              {t.withdraw}
            </ButtonLink>
          ) : null}
          {back(inSheet || (waiting && !borrows) || onward !== null || (settled && statement.kept > 0n) ? "outlined" : "primary")}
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
      <Document gap="gap-6" testId="receipt" hash={hash} flat>
        {inSheet ? (
          <Outcome mark="done">{figure}</Outcome>
        ) : (
          <div className="flex items-end justify-between gap-3">
            {figure}
            <Stamp tone="positive">{toWallet ? t.delivered : t.received}</Stamp>
          </div>
        )}
        <div className="flex flex-col gap-4">
          <Rows>
            {lines.map(({ label, value, testId, whole: exact, words }) => (
              <Line key={testId} label={label} testId={testId} title={exact === value ? undefined : exact} figure={words ? "min-w-0 !whitespace-normal break-words font-sans font-medium" : undefined}>
                {value}
              </Line>
            ))}
            <Transaction hash={hash} url={operation.explorerUrl} />
          </Rows>
          {inSheet ? notes : null}
        </div>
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

/** The operation on the network: its hash, to copy or to look up. In the simulation there is none. */
function Transaction({ hash, url }: { hash: string; url: string | null }) {
  const { copy } = useCopy();
  const { state, copyIt, whole } = useCopied<HTMLSpanElement>(hash);
  const t = copy.receipt;
  if (url === null) {
    return (
      <div className="flex items-baseline justify-between gap-3 text-body">
        <span className="text-muted">{t.operation}</span>
        <span data-testid="receipt-simulated" className="text-right text-small">
          {t.simulated}
        </span>
      </div>
    );
  }
  const done = state === "copied";
  return (
    <div className="flex items-center justify-between gap-3 text-body">
      <span className="flex shrink-0 flex-col">
        <span className="text-muted">{t.operation}</span>
        <a href={url} target="_blank" rel="noreferrer" data-testid="receipt-link" className="-my-2 inline-flex min-h-11 items-center gap-1 text-small font-medium underline underline-offset-2 hover:text-positive">
          {t.see}
          <span aria-hidden="true">↗</span>
        </a>
      </span>
      <span className="flex min-w-0 items-center gap-1">
        <span ref={whole} title={hash} data-testid="receipt-hash" className="code min-w-0 select-text break-all text-right text-small">
          {state === "byHand" ? hash : `${hash.slice(0, 6)}…${hash.slice(-6)}`}
        </span>
        <button type="button" data-testid="receipt-copy" aria-label={done ? copy.receive.copied : `${copy.money.copy}: ${t.operation}`} onClick={() => void copyIt()} className="-mr-3 grid size-11 shrink-0 place-items-center text-muted hover:text-ink">
          <Glyph name={done ? "check" : "copy"} className="size-[18px]" />
        </button>
      </span>
    </div>
  );
}
