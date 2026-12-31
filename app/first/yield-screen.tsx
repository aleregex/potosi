"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { SCALE, bondsFromFaucet, earningsAt, exampleStatement, formatMoney, formatYearlyRate, worthOf } from "@/lib/potosi";
import { CENT, FINE, useFigures } from "./figures";
import { Info } from "./info";
import { Document, Fold, Folds, Main, Screen, Title, Waiting } from "./parts";
import { ValueChart } from "./value-chart";
import { useVisit, type Visit } from "./use-statement";

/** The detail behind the chart of the account: what its bonds would bring in a year, a month and a day, one bond over time, and where that comes from. What was earned is on the account. */
export function YieldScreen() {
  const visit = useVisit();
  return visit === null ? <Waiting /> : <Yield visit={visit} />;
}

function Yield({ visit }: { visit: Visit }) {
  const { copy, locale } = useCopy();
  const { mode } = usePotosi();
  const { money, bonds } = useFigures();
  const { statement, price } = visit;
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
      back="room"
      intro={
        <>
          <Title>{t.title}</Title>
          <Document gap="gap-6" flat>
            <div className="relative flex flex-col">
              <Main label={`${none ? t.exampleTitle : t.yoursTitle} · ${t.year.toLowerCase()}`} testId="yield-year" tone="text-positive">
                {gain(year)}
              </Main>
              {none ? null : (
                <div className="absolute right-0 top-0 text-left">
                  <Info about={t.yoursTitle} testId="yield-info">
                    {basis}
                  </Info>
                </div>
              )}
            </div>
            {none ? basis : null}
            <div className="flex flex-col gap-4">
              <dl className="grid grid-cols-2 divide-x divide-line border border-line">
                {[
                  { name: t.month, figure: gain(month), testId: "yield-month" },
                  { name: t.day, figure: gain(day, FINE), testId: "yield-day" },
                ].map(({ name, figure, testId }) => (
                  <div key={testId} className="px-4 py-2.5">
                    <dt className="text-note text-muted">{name}</dt>
                    <dd className="numeric text-lead font-medium text-positive" data-testid={testId}>
                      {figure}
                    </dd>
                  </div>
                ))}
              </dl>
              {/* A year ahead is not money that is there. */}
              <p className="text-center text-note text-muted">
                <span data-testid="yield-rate">{fill(t.rate, { rate })}</span> · <span data-testid="yield-expected">{copy.account.growth.expected}</span>
              </p>
            </div>
          </Document>
        </>
      }
    >
      <Document>
        <p className="flex items-baseline justify-between gap-3">
          <span className="text-small text-muted">{t.one}</span>
          <span className="numeric text-head font-semibold" data-testid="bond-value">
            {formatMoney(worthOf(SCALE, price), locale, FINE)}
          </span>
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
