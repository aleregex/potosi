"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { SCALE, TEST_WALLET_BONDS, bondsFromFaucet, certificateNumber, formatMoney, formatShare, formatWhole, formatYearlyRate, situationOf, type ActivityFeed, type Statement } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { Operations } from "./operations";
import { ButtonLink, Caps, Certificate, Document, Hairline, Line, Note, Screen, Title, Waiting } from "./parts";
import { PriceNotice } from "./price-refresh";
import { useVisit, type Visit } from "./use-statement";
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

/**
 * Screen 1 for an account that holds no bonds: where they come from and, where
 * a faucet gives test ones, the button that asks for them. The certificate is
 * the visitor's own at zero, the same sheet that fills once the bonds arrive.
 */
function NoBonds({ visit, operations }: { visit: Visit; operations: ActivityFeed | null }) {
  const { copy, locale } = useCopy();
  const { mode, takeTestBonds } = usePotosi();
  const t = copy.account;
  const { statement, price } = visit;
  const faucet = bondsFromFaucet(mode);
  return (
    <Screen
      step={0}
      intro={
        <>
          <Title>{t.empty.title}</Title>
          <Situation statement={statement} />
          <p data-testid="where-bonds-come-from" className="text-[16px] leading-[1.45] lg:text-pretty lg:text-[18px]">
            {faucet ? t.empty.test : t.empty.buy}
          </p>
        </>
      }
      actions={
        faucet ? (
          <ActionButton testId="get-bonds" action={() => takeTestBonds(TEST_WALLET_BONDS)}>
            {fill(t.empty.submit, { bonds: formatWhole(TEST_WALLET_BONDS, locale) })}
          </ActionButton>
        ) : undefined
      }
    >
      <Certificate corner={<CertificateNumber address={visit.account.address} />} value={formatMoney(statement.value, locale)} valueTestId="value">
        <Line label={t.yield} size="text-[14px]" figure="font-medium text-positive" testId="yearly">
          {fill(t.yearly, { rate: formatYearlyRate(price.accrual.ratePerDay, locale) })}
        </Line>
      </Certificate>
      {/* Bonds that were sold leave a past worth reading. A new account has none. */}
      {operations !== null && operations.items.length > 0 ? (
        <section className="flex flex-col gap-1.5" data-testid="operations">
          <Caps as="h2">{t.operations}</Caps>
          <Operations items={operations.items} now={operations.now} />
        </section>
      ) : null}
    </Screen>
  );
}

/** Screen 1: what the visitor has, what it earns and what can be taken. */
export function AccountScreen() {
  const { copy, locale } = useCopy();
  const visit = useVisit();
  const { mode } = usePotosi();
  const operations = useFollowing(async (client, account) => (account === null ? null : client.activityOf(account)));
  if (visit === null) return <Waiting step={0} />;
  if (situationOf(visit.statement) === "noBonds") return <NoBonds visit={visit} operations={operations.data} />;
  const t = copy.account;
  const { statement, price } = visit;
  const money = (value: bigint) => formatMoney(value, locale);
  const paused = statement.limit === 0n && statement.bonds > 0n;

  return (
    <Screen
      step={0}
      intro={
        <>
          <Title>{t.title}</Title>
          <Situation statement={statement} />
        </>
      }
      actions={
        <>
          <PriceNotice />
          {statement.available >= CENT || statement.owed === 0n ? (
            <ButtonLink href="/get" look="primary" testId="go-get">
              {t.get}
            </ButtonLink>
          ) : null}
          {statement.owed > 0n ? (
            <ButtonLink href="/give-back" look={statement.available >= CENT ? "outlined" : "primary"} testId="go-give-back">
              {t.giveBack}
            </ButtonLink>
          ) : null}
          {statement.owed === 0n && statement.kept > 0n ? (
            <ButtonLink href="/free" look="outlined" testId="go-free">
              {copy.free.release}
            </ButtonLink>
          ) : null}
          <Note>{t.note}</Note>
        </>
      }
    >
      <Certificate
        corner={<CertificateNumber address={visit.account.address} />}
        value={money(statement.value)}
        valueTestId="value"
        about={statement.bonds > 0n && bondsFromFaucet(mode) ? t.faucet : undefined}
      >
        <Line label={t.yield} size="text-[14px]" figure="font-medium text-positive" testId="yearly">
          {fill(t.yearly, { rate: formatYearlyRate(price.accrual.ratePerDay, locale) })}
        </Line>
        <div className="flex items-baseline justify-between gap-3 text-[14px]">
          <span className="text-muted">{t.today}</span>
          <span className="font-medium text-positive" data-testid="earned-today">
            {statement.earnedToday >= CENT ? <span className="numeric">+{money(statement.earnedToday)}</span> : t.todayTiny}
          </span>
        </div>
        <ValueChart bonds={statement.bonds} />
      </Certificate>

      <Document testId="available-document">
        <Caps as="h2">{t.available}</Caps>
        <p className="numeric text-[30px] font-medium leading-[1.15]" data-testid="available">
          {money(statement.available)}
        </p>
        <div aria-hidden="true" className="mt-0.5 h-2 border border-ink bg-desk">
          <div className="h-full bg-ink" style={{ width: `${statement.usedShare * 100}%` }} data-testid="used-bar" />
        </div>
        <div className="flex justify-between gap-3 text-[12px] text-muted">
          <span data-testid="used">{fill(t.used, { amount: money(statement.owed) })}</span>
          <span data-testid="limit-share">{fill(t.limit, { share: formatShare(price.maxLtvBps, locale) })}</span>
        </div>
        {paused ? (
          <p className="text-[13px]" data-testid="paused">
            {t.paused}
          </p>
        ) : null}
        <Hairline />
        <Line label={t.owed} testId="owed">
          <span className="text-[16px]">{money(statement.owed)}</span>
        </Line>
      </Document>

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
    </Screen>
  );
}
