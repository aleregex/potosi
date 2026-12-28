"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { ACTION_PATH, PLACE_PATH, useRoom } from "@/app/ui/frame";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { bondsFromFaucet, formatYearlyRate, nextAction, situationOf, type AccountAction, type Statement } from "@/lib/potosi";
import { OneProblem } from "./action-button";
import { useEarning, useEarningText } from "./earning";
import { CENT, useFigures } from "./figures";
import { LimitBar } from "./limit-bar";
import { missingOf } from "./missing";
import { Operations } from "./operations";
import { ButtonLink, Certificate, INLINE_LINK, Note, Screen, Waiting } from "./parts";
import { PendingLine } from "./pending";
import { PriceNotice } from "./price-refresh";
import { TestBondsButton, useBondSource } from "./test-bonds";
import { useVisit, type Visit } from "./use-statement";

export const ACTION_TEST_ID: Record<AccountAction, string> = { deposit: "go-deposit", withdraw: "go-withdraw", get: "go-get", giveBack: "go-give-back" };

/** Screen 1, the home of the account: what there is, two lines that open, and the one step that is most useful now. */
export function AccountScreen() {
  useRoom("account");
  const { copy } = useCopy();
  const visit = useVisit();
  const operations = useFollowing(async (client, account) => (account === null ? null : client.activityOf(account)));
  const t = copy.account;
  if (visit === null) {
    return (
      <Waiting place="account">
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
  return (
    <Screen
      place="account"
      intro={
        <>
          <Worth visit={visit} />
          <PendingLine visit={visit} />
        </>
      }
      more={
        <section className="mt-2 flex flex-col gap-2" data-testid="operations">
          <h2 className="text-[15px] font-medium">{t.operations}</h2>
          {operations.data === null ? (
            <p className="text-[14px] text-muted">{operations.failed ? t.noOperations : copy.common.loading}</p>
          ) : operations.data.items.length === 0 ? (
            <p className="text-[14px] text-muted">{t.noneYet}</p>
          ) : (
            <Operations items={operations.data.items} now={operations.data.now} />
          )}
        </section>
      }
    >
      <Rows visit={visit} />
      <LimitBar visit={visit} />
      <Next visit={visit} operations={operations.data?.items ?? null} />
    </Screen>
  );
}

/** The value of the bonds, and beside it what they earn. */
function Worth({ visit }: { visit: Visit }) {
  const { copy, locale } = useCopy();
  const { mode } = usePotosi();
  const { money } = useFigures();
  const earning = useEarning(visit);
  const earningText = useEarningText();
  const { statement, price } = visit;
  const t = copy.account;
  return (
    <Certificate>
      <h1 className="font-serif text-[18px] font-semibold leading-[1.2]">{t.title}</h1>
      <p className="numeric text-[40px] font-medium leading-[1.1] lg:text-[52px]" data-testid="value">
        {money(statement.value)}
      </p>
      {statement.bonds === 0n ? (
        <p className="text-[15px] leading-[1.4] text-muted" data-testid="no-bonds">
          {fill(t.none, { rate: formatYearlyRate(price.accrual.ratePerDay, locale) })}{" "}
          <Link href={PLACE_PATH.yield} data-testid="go-yield" className={INLINE_LINK}>
            {t.how}
          </Link>
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-x-3">
            <p className="text-[15px] font-medium text-positive" data-testid="earned-today">
              {earningText(visit, earning)}
            </p>
            <Link href={PLACE_PATH.yield} data-testid="go-yield" className={`-my-2 inline-flex min-h-11 items-center text-[14px] ${INLINE_LINK}`}>
              {t.how}
            </Link>
          </div>
          {earning.since !== null && earning.since >= CENT && earning.since > earning.today ? (
            <p className="text-[14px] text-positive" data-testid="earned-since">
              {fill(t.since, { amount: money(earning.since) })}
            </p>
          ) : null}
          {bondsFromFaucet(mode) ? (
            <p className="text-[13px] text-muted" data-testid="bonds-from">
              {t.faucet}
            </p>
          ) : null}
        </>
      )}
    </Certificate>
  );
}

/** A whole line that opens a screen: a name, a figure and a sentence. */
function Row({ href, testId, title, figure, caption, children }: { href: string; testId: string; title: string; figure: string; caption?: string; children: ReactNode }) {
  return (
    <Link href={href} data-testid={testId} className="flex min-h-[84px] items-center gap-3 px-4 py-3.5 hover:bg-desk lg:px-5">
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex items-baseline justify-between gap-3">
          <span className="font-serif text-[18px] font-semibold">{title}</span>
          <span className="numeric whitespace-nowrap text-[17px] font-medium" data-testid={`${testId}-figure`}>
            {figure}
          </span>
        </span>
        <span className="flex items-baseline justify-between gap-4 text-[14px] leading-[1.4] text-muted">
          <span data-testid={`${testId}-text`} className="lg:text-pretty">
            {children}
          </span>
          {caption === undefined ? null : <span className="shrink-0 text-[13px]">{caption}</span>}
        </span>
      </span>
      <span aria-hidden="true" className="text-[22px] leading-none text-muted">
        ›
      </span>
    </Link>
  );
}

function bondsText({ bonds, wallet, kept }: Statement): "none" | "kept" | "wallet" | "both" {
  if (bonds === 0n) return "none";
  return wallet === 0n ? "kept" : kept === 0n ? "wallet" : "both";
}

/** The sentence for the dollars. While every bond is still in the wallet, depositing them comes first. */
function dollarsText(statement: Statement): "noBonds" | "keepFirst" | "canTake" | "notNow" | "owing" | "owingFull" | "owingPaused" {
  const situation = situationOf(statement);
  if (situation === "blocked") return "notNow";
  return situation === "canTake" && statement.kept === 0n ? "keepFirst" : situation;
}

function Rows({ visit }: { visit: Visit }) {
  const { copy } = useCopy();
  const { money, bonds } = useFigures();
  const { statement, account } = visit;
  const t = copy.account;
  const say = dollarsText(statement);
  return (
    <nav aria-label={copy.header.path} data-testid="rows" className="flex flex-col divide-y divide-line rounded-form border border-ink bg-surface">
      <Row href={PLACE_PATH.bonds} testId="row-bonds" title={t.bonds.title} figure={bonds(statement.bonds)}>
        {fill(t.bonds[bondsText(statement)], { kept: bonds(statement.kept), wallet: bonds(statement.wallet) })}
      </Row>
      <Row href={PLACE_PATH.dollars} testId="row-dollars" title={t.dollars.title} figure={money(account.balances.ptsi)} caption={t.dollars.where}>
        {fill(t.dollars[say], { owed: money(statement.owed), available: money(statement.available) })}
      </Row>
    </nav>
  );
}

/** The one button of the account: the most useful step in the state it is in. */
function Next({ visit, operations }: { visit: Visit; operations: Parameters<typeof useBondSource>[0] }) {
  const { copy } = useCopy();
  const source = useBondSource(operations);
  const { statement } = visit;
  const t = copy.account;
  const missing = missingOf(visit);
  const next = nextAction(statement, missing) ?? (statement.owed > 0n ? "giveBack" : null);
  const notNow = missing.deposit === "stopped" ? t.notNow.stopped : missing.get === "price" ? t.notNow.price : null;
  return (
    <div className="flex flex-col gap-2.5 lg:max-w-[420px]" data-testid="next">
      <OneProblem>
        <PriceNotice />
        {notNow === null ? null : (
          <p className="text-[14px] leading-[1.4]" data-testid="not-now">
            {notNow}
          </p>
        )}
        {statement.bonds === 0n && statement.owed === 0n ? (
          <>
            {source.left ? <TestBondsButton statement={statement} look="primary" /> : null}
            <Note>
              <span data-testid="where-bonds-come-from">{source.text}</span>
            </Note>
          </>
        ) : next === null ? null : (
          <ButtonLink href={ACTION_PATH[next]} look="primary" testId={ACTION_TEST_ID[next]}>
            {t.actions[next]}
          </ButtonLink>
        )}
      </OneProblem>
    </div>
  );
}
