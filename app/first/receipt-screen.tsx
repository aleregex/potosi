"use client";

import { use } from "react";
import { useCopy } from "@/app/copy";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { formatCount, formatMoney, formatWhen } from "@/lib/potosi";
import { ButtonLink, Caps, Document, Entries, Figure, Hairline, INLINE_LINK, Line, Screen, Stamp, Title, Waiting } from "./parts";
import { useVisit } from "./use-statement";

/** The four things an account can do, each with its receipt: where it belongs, and whether it reached the wallet or left it. */
const SHOWN = {
  deposit: { place: "deposit", inBonds: true, toWallet: false, title: "depositedTitle", did: "deposited" },
  mint: { place: "get", inBonds: false, toWallet: true, title: "title", did: "took" },
  repay: { place: "giveBack", inBonds: false, toWallet: false, title: "returnedTitle", did: "returned" },
  withdraw: { place: "withdraw", inBonds: true, toWallet: true, title: "withdrawnTitle", did: "withdrawn" },
} as const;
const isShown = (kind: string): kind is keyof typeof SHOWN => Object.hasOwn(SHOWN, kind);

/** Screen 3: proof of one operation, found again by its transaction. */
export function ReceiptScreen({ params }: { params: Promise<{ hash: string }> }) {
  const { hash } = use(params);
  const { copy, locale } = useCopy();
  const visit = useVisit();
  const operations = useFollowing(async (client, account) => (account === null ? null : client.activityOf(account)));
  if (visit === null || (operations.data === null && !operations.failed)) return <Waiting place="get" />;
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
  const count = formatCount(operation.amount, locale);
  return (
    <Screen
      place={place}
      intro={<Title>{fill(t[title], { amount: count })}</Title>}
      outro={operation.kind === "mint" ? <p className="text-[15px] leading-[1.45] lg:text-[clamp(16px,0.9vw,18px)]">{t.yours}</p> : null}
      actions={back}
    >
      <Document gap="gap-2.5" testId="receipt">
        <Caps as="h2">{t.label}</Caps>
        <Stamp tone="positive">{toWallet ? t.delivered : t.received}</Stamp>
        <Entries
          rows={[
            { label: t[did], value: inBonds ? <span className="tabular-nums">{fill(copy.operations.bonds, { count })}</span> : <Figure>{formatMoney(operation.amount, locale)}</Figure>, testId: "receipt-amount" },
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
          <span className="text-[20px]">{formatMoney(statement.keptValue, locale)}</span>
        </Line>
        {statement.keptValue === 0n ? null : <p className="text-[13px] text-positive">{t.keptNote}</p>}
        <Hairline />
        <Line label={t.owed} testId="receipt-owed">
          <span className="text-[20px]">{formatMoney(statement.owed, locale)}</span>
        </Line>
      </Document>
    </Screen>
  );
}
