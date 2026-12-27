"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { SCALE, bondsFromFaucet, certificateNumber, formatCount, formatMoney, formatShare, formatYearlyRate, missingFor, nextAction, situationOf, type Statement } from "@/lib/potosi";
import { AccountActions, BondSource } from "./account-actions";
import { Operations } from "./operations";
import { Caps, Certificate, Document, Hairline, INLINE_LINK, Line, Screen, Title, Waiting } from "./parts";
import { PriceNotice } from "./price-refresh";
import { useVisit } from "./use-statement";
import { ValueChart } from "./value-chart";

const CENT = SCALE / 100n;

/** What the visitor has and what comes next, in a sentence or two. */
export function Situation({ statement }: { statement: Statement }) {
  const { copy, locale } = useCopy();
  const money = (value: bigint) => formatMoney(value, locale);
  return (
    <p data-testid="situation" className="text-[16px] leading-[1.45] lg:text-pretty lg:text-[18px]">
      {fill(copy.account.situation[situationOf(statement)], {
        value: money(statement.value),
        available: money(statement.available),
        owed: money(statement.owed),
      })}
    </p>
  );
}

const CertificateNumber = ({ address }: { address: string }) => {
  const { copy } = useCopy();
  return (
    <span className="caps whitespace-nowrap !normal-case !text-ink" data-testid="certificate-number">
      {fill(copy.account.number, { number: certificateNumber(address) })}
    </span>
  );
};

/** One of the four figures of the account. They are there at zero too. */
function Cell({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <div className="flex flex-col">
      <dt className="text-[12px] leading-[1.35] text-muted lg:text-[13px]">{label}</dt>
      <dd className="numeric text-[18px] font-medium" data-testid={testId}>
        {children}
      </dd>
    </div>
  );
}

/**
 * Screen 1, the same for every account: what there is, on the certificate, and
 * the four things a person does with it, none of them ever locked.
 */
export function AccountScreen() {
  const { copy, locale } = useCopy();
  const { mode } = usePotosi();
  const visit = useVisit();
  const operations = useFollowing(async (client, account) => (account === null ? null : client.activityOf(account)));
  const t = copy.account;
  if (visit === null) {
    return (
      <Waiting place="deposit">
        <p className="text-[14px] leading-[1.45] text-muted" data-testid="account-about">
          {t.about}{" "}
          <Link href="/proof" className={INLINE_LINK}>
            {copy.enter.proof}
          </Link>
          {". "}
          <Link href="/accounts" className={INLINE_LINK}>
            {copy.accounts.link}
          </Link>
          .
        </p>
      </Waiting>
    );
  }
  const { statement, price, account } = visit;
  const money = (value: bigint) => formatMoney(value, locale);
  const missing = missingFor(statement, account.position.state);
  // With nothing to do yet, the way in; with a debt that waits, the way out of it.
  const main = nextAction(statement, missing) ?? (statement.owed > 0n ? "giveBack" : "deposit");

  return (
    <Screen
      place="account"
      gap="gap-3"
      intro={
        <>
          <Title>{statement.bonds === 0n && statement.owed === 0n ? t.emptyTitle : t.title}</Title>
          <Situation statement={statement} />
        </>
      }
      actions={
        <>
          <PriceNotice />
          <AccountActions missing={missing} main={main} />
          <BondSource statement={statement} operations={operations.data?.items ?? null} />
        </>
      }
      more={
        <>
          {statement.bonds === 0n ? null : (
            <Document testId="earnings">
              <div className="flex items-baseline justify-between gap-3 text-[14px]">
                <span className="text-muted">{t.today}</span>
                <span className="font-medium text-positive" data-testid="earned-today">
                  {statement.earnedToday >= CENT ? <span className="numeric">+{money(statement.earnedToday)}</span> : t.todayTiny}
                </span>
              </div>
              <ValueChart bonds={statement.bonds} />
            </Document>
          )}
          <section className="flex flex-col gap-1.5" data-testid="operations">
            <Caps as="h2">{t.operations}</Caps>
            {operations.data === null ? (
              <p className="text-[14px] text-muted">{operations.failed ? t.noOperations : copy.common.loading}</p>
            ) : operations.data.items.length === 0 ? (
              <p className="text-[14px] text-muted">{t.none}</p>
            ) : (
              <Operations items={operations.data.items} now={operations.data.now} />
            )}
          </section>
        </>
      }
    >
      <Certificate
        corner={<CertificateNumber address={account.address} />}
        value={money(statement.value)}
        valueTestId="value"
        about={statement.bonds > 0n && bondsFromFaucet(mode) ? t.faucet : undefined}
      >
        <Line label={t.yield} size="text-[14px]" figure="font-medium text-positive" testId="yearly">
          {fill(t.yearly, { rate: formatYearlyRate(price.accrual.ratePerDay, locale) })}
        </Line>
        <Hairline className="my-1" />
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2" data-testid="figures">
          <Cell label={t.figures.wallet} testId="wallet-bonds">
            {formatCount(statement.wallet, locale)}
          </Cell>
          <Cell label={t.figures.kept} testId="kept-bonds">
            {formatCount(statement.kept, locale)}
          </Cell>
          <Cell label={t.figures.owed} testId="owed">
            {money(statement.owed)}
          </Cell>
          <Cell label={t.figures.available} testId="available">
            {money(statement.available)}
          </Cell>
        </dl>
        {statement.bonds === 0n ? null : (
          <>
            <div aria-hidden="true" className="mt-1 h-2 border border-ink bg-desk">
              <div className="h-full bg-ink" style={{ width: `${statement.usedShare * 100}%` }} data-testid="used-bar" />
            </div>
            <p className="text-right text-[12px] text-muted" data-testid="limit-share">
              {fill(t.limit, { share: formatShare(price.maxLtvBps, locale) })}
            </p>
          </>
        )}
      </Certificate>
    </Screen>
  );
}
