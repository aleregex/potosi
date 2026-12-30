"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { SCALE, bondsFromFaucet, earningsAt, exampleStatement, formatMoney, formatYearlyRate, worthOf } from "@/lib/potosi";
import { useEarning } from "./earning";
import { CENT, FINE, useFigures } from "./figures";
import { GrowthChart } from "./growth-chart";
import { Info } from "./info";
import { Document, Fold, Folds, Hairline, Line, Screen, Title, Waiting } from "./parts";
import { useInSheet } from "./sheet";
import { ValueChart } from "./value-chart";
import { useVisit, type Visit } from "./use-statement";

/** Why the value goes up: one bond over time, where that comes from, and what the bonds of this account earn. */
export function YieldScreen() {
  const visit = useVisit();
  return visit === null ? <Waiting /> : <Yield visit={visit} />;
}

function Yield({ visit }: { visit: Visit }) {
  const inSheet = useInSheet() !== null;
  const { copy, locale } = useCopy();
  const { mode } = usePotosi();
  const { money, bonds } = useFigures();
  const { statement, price } = visit;
  const earning = useEarning(visit);
  const t = copy.yield;
  const rate = formatYearlyRate(price.accrual.ratePerDay, locale);
  const none = statement.bonds === 0n;
  const shown = none ? exampleStatement(price) : statement;
  const { day, month, year } = earningsAt(shown.value, price.accrual);
  // Under a cent it is said in words: "$0.00" would read as nothing. What a day brings keeps two decimals more, or it would not add up to the month.
  const gain = (value: bigint, decimals = 2) => (value < CENT ? t.tiny : `+${formatMoney(value, locale, decimals)}`);
  const basis = (
    <p className="text-small leading-[1.45] text-muted" data-testid="yield-basis">
      {fill(none ? t.example : t.yours, { bonds: bonds(shown.bonds), value: money(shown.value), rate })}
    </p>
  );
  return (
    <Screen
      intro={
        <>
          <Title>{t.title}</Title>
          <Document gap="gap-2" flat>
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-body font-semibold">{none ? t.exampleTitle : t.yoursTitle}</h2>
              {none ? null : (
                <Info about={t.yoursTitle} testId="yield-info">
                  {basis}
                </Info>
              )}
            </div>
            {none ? basis : null}
            <p className="numeric text-[40px] font-semibold leading-[1.1] tracking-[-0.03em] text-positive" data-testid="yield-year">
              {gain(year)}
            </p>
            <p className="-mt-1 pb-1 text-small text-muted">
              {t.year} · <span data-testid="yield-rate">{fill(t.rate, { rate })}</span>
            </p>
            {/* A year ahead is not money that is there. */}
            <p className="-mt-1.5 pb-1 text-note text-muted" data-testid="yield-expected">
              {copy.account.growth.expected}
            </p>
            <Line label={t.month} testId="yield-month" figure="font-medium text-positive">
              {gain(month)}
            </Line>
            <Line label={t.day} testId="yield-day" figure="font-medium text-positive">
              {gain(day, FINE)}
            </Line>
            {none || earning.since === null || earning.since < CENT ? null : (
              <>
                <Hairline className="my-0.5" />
                <Line label={t.since} testId="yield-since" figure="font-medium text-positive">
                  {gain(earning.since)}
                </Line>
              </>
            )}
          </Document>
        </>
      }
    >
      {/* In the sheet the same bars are right behind it. */}
      {inSheet || none ? null : <GrowthChart visit={visit} earning={earning} />}
      <Document>
        <p className="text-body font-semibold">{t.one}</p>
        <p className="numeric text-[28px] font-medium leading-[1.1]" data-testid="bond-value">
          {formatMoney(worthOf(SCALE, price), locale, FINE)}
        </p>
        <ValueChart />
      </Document>
      <Folds>
        <Fold title={t.whyTitle}>
          <p data-testid="yield-why">{fill(t.why, { rate })}</p>
        </Fold>
        <Fold title={t.mayFallTitle}>
          <p data-testid="yield-may-fall">
            {t.mayFall}
            {bondsFromFaucet(mode) ? ` ${t.test}` : ""}
          </p>
        </Fold>
      </Folds>
    </Screen>
  );
}
