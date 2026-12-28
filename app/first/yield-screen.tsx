"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { SCALE, bondsFromFaucet, earningsAt, exampleStatement, formatMoney, formatYearlyRate, worthOf } from "@/lib/potosi";
import { useEarning } from "./earning";
import { CENT, FINE, useFigures } from "./figures";
import { Document, Hairline, Line, Screen, Title, Waiting } from "./parts";
import { ValueChart } from "./value-chart";
import { useVisit, type Visit } from "./use-statement";

/** Why the value goes up: one bond over time, where that comes from, and what the bonds of this account earn. */
export function YieldScreen() {
  const visit = useVisit();
  return visit === null ? <Waiting place="yield" /> : <Yield visit={visit} />;
}

function Yield({ visit }: { visit: Visit }) {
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
  return (
    <Screen
      back="room"
      place="yield"
      intro={
        <>
          <Title>{t.title}</Title>
          <Document>
            <p className="text-[15px] text-muted">{t.one}</p>
            <p className="numeric text-[34px] font-medium leading-[1.1]" data-testid="bond-value">
              {formatMoney(worthOf(SCALE, price), locale, FINE)}
            </p>
            <p className="text-[15px] font-medium text-positive" data-testid="yield-rate">
              {fill(t.rate, { rate })}
            </p>
            <ValueChart />
          </Document>
        </>
      }
    >
      <section className="flex flex-col gap-2 text-[16px] leading-[1.45]">
        <h2 className="font-serif text-[20px] font-semibold">{t.whyTitle}</h2>
        <p data-testid="yield-why">{fill(t.why, { rate })}</p>
        <p className="text-muted">
          {t.mayFall}
          {bondsFromFaucet(mode) ? ` ${t.test}` : ""}
        </p>
      </section>
      <Document gap="gap-2">
        <h2 className="font-serif text-[18px] font-semibold">{none ? t.exampleTitle : t.yoursTitle}</h2>
        <p className="mb-1 text-[15px] leading-[1.45] text-muted" data-testid="yield-basis">
          {fill(none ? t.example : t.yours, { bonds: bonds(shown.bonds), value: money(shown.value), rate })}
        </p>
        <Line label={t.day} testId="yield-day" figure="font-medium text-positive">
          {gain(day, FINE)}
        </Line>
        <Line label={t.month} testId="yield-month" figure="font-medium text-positive">
          {gain(month)}
        </Line>
        <Line label={t.year} testId="yield-year" figure="font-medium text-positive">
          {gain(year)}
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
    </Screen>
  );
}
