"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { SCALE, bondsFromFaucet, formatMoney, formatYearlyRate, worthOf } from "@/lib/potosi";
import { useEarning } from "./earning";
import { CENT, useFigures } from "./figures";
import { Document, Line, Screen, Title, Waiting } from "./parts";
import { FINE, ValueChart } from "./value-chart";
import { useVisit, type Visit } from "./use-statement";

/** Why the value goes up: one bond over time, where that comes from, and what this account earned. */
export function YieldScreen() {
  const visit = useVisit();
  return visit === null ? <Waiting place="yield" /> : <Yield visit={visit} />;
}

function Yield({ visit }: { visit: Visit }) {
  const { copy, locale } = useCopy();
  const { mode } = usePotosi();
  const { money } = useFigures();
  const { statement, price } = visit;
  const earning = useEarning(visit);
  const t = copy.yield;
  // Under a cent it is said in words: "$0.00" would read as nothing.
  const gain = (value: bigint) => (value < CENT ? t.tiny : `+${money(value)}`);
  return (
    <Screen
      back="/account"
      place="yield"
      intro={
        <>
          <Title>{t.title}</Title>
          <Document>
            <p className="text-[15px] text-muted">{t.one}</p>
            <p className="numeric text-[34px] font-medium leading-[1.1]" data-testid="bond-value">
              {formatMoney(worthOf(SCALE, price), locale, FINE)}
            </p>
            <ValueChart />
          </Document>
        </>
      }
    >
      <section className="flex flex-col gap-2 text-[16px] leading-[1.45]">
        <h2 className="font-serif text-[20px] font-semibold">{t.whyTitle}</h2>
        <p data-testid="yield-why">{fill(t.why, { rate: formatYearlyRate(price.accrual.ratePerDay, locale) })}</p>
        <p className="text-muted">
          {t.mayFall}
          {bondsFromFaucet(mode) ? ` ${t.test}` : ""}
        </p>
      </section>
      <Document gap="gap-2">
        <h2 className="mb-1 font-serif text-[18px] font-semibold">{t.yoursTitle}</h2>
        {statement.bonds === 0n ? (
          <p className="text-[15px] text-muted">{t.noBonds}</p>
        ) : (
          <>
            {earning.since === null ? null : (
              <Line label={t.since} testId="yield-since" figure="font-medium text-positive">
                {gain(earning.since)}
              </Line>
            )}
            <Line label={t.today} testId="yield-today" figure="font-medium text-positive">
              {gain(earning.today)}
            </Line>
            <Line label={t.perYear} testId="yield-year" figure="font-medium text-positive">
              {gain(earning.perYear)}
            </Line>
          </>
        )}
      </Document>
    </Screen>
  );
}
