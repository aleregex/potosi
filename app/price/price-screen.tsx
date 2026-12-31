"use client";

import { useMemo } from "react";
import { usePotosi } from "@/app/potosi-provider";
import { Badge, LABEL, PageHeader, SECTION, SECTION_TITLE, Stat } from "@/app/ui/primitives";
import { Loading } from "@/app/ui/read-problem";
import { DEFAULT_PARAMS, ERROR_MESSAGES, HOUR, LIVE_PARAMS, formatAge, formatAmount, formatBps, simulateWeek, type OracleStatus, type PriceInfo } from "@/lib/potosi";
import { LimitChart, PriceChart } from "./week-charts";

const STATUS = {
  ok: { label: "ok", tone: "positive" },
  stale: { label: "stale", tone: "warning" },
  out_of_range: { label: "out of range", tone: "danger" },
  failed: { label: "failed", tone: "danger" },
} as const satisfies Record<OracleStatus, { label: string; tone: string }>;

const price7 = (value: bigint) => formatAmount(value, { minDecimals: 7 });

function MintPrice({ price }: { price: PriceInfo }) {
  if (price.mintPrice !== null) {
    return <Stat label="Price for getting dollars" value={price7(price.mintPrice)} unit="USD" hint="The lower of the official price with interest and the market price" testId="price-mint" />;
  }
  return (
    <div>
      <p className={LABEL}>Price for getting dollars</p>
      <p className="mt-1 text-small font-semibold text-danger" data-testid="price-mint">
        {price.mintPriceError ? ERROR_MESSAGES[price.mintPriceError] : "Unavailable"}
      </p>
    </div>
  );
}

function Oracles({ price }: { price: PriceInfo }) {
  return (
    <section className={SECTION}>
      <h2 className={SECTION_TITLE}>Price sources</h2>
      <table className="mt-2 w-full text-small">
        <thead>
          <tr className="border-b border-line text-left text-muted">
            <th scope="col" className="py-1.5 font-medium">Price source</th>
            <th scope="col" className="py-1.5 text-right font-medium">Value (USD)</th>
            <th scope="col" className="py-1.5 text-right font-medium">Status</th>
          </tr>
        </thead>
        <tbody>
          {price.oracles.map((oracle) => (
            <tr key={oracle.name} className="border-b border-line last:border-b-0" data-testid={`oracle-row-${oracle.name}`}>
              <th scope="row" className="py-1.5 text-left font-medium">{oracle.name}</th>
              <td className="numeric py-1.5 text-right">{oracle.price === null ? "no value" : price7(oracle.price)}</td>
              <td className="py-1.5 text-right">
                <Badge tone={STATUS[oracle.status].tone}>{STATUS[oracle.status].label}</Badge>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-note text-muted" data-testid="oracle-rules">
        Only readings marked ok count toward the market price: up to {LIVE_PARAMS.oracleMaxAgeSecs / HOUR} hours old and close to
        the official price. The newest one has to agree with it too. A change of these rules is announced on the network five
        days before it takes effect.
      </p>
    </section>
  );
}

export function PriceScreen() {
  const { mode, snapshot } = usePotosi();
  const week = useMemo(() => simulateWeek(), []);

  if (snapshot === null) return <Loading>Loading the price…</Loading>;
  const { price } = snapshot;
  // The charts are a simulated week. Real time has no place on them.
  const chartNow = mode === "mock" ? price.now : null;

  return (
    <div className="space-y-7">
      <PageHeader title="Price" lead="The bond's price and how much you can borrow against it today." />

      {/* The two numbers that decide how many dollars a bond gives, then where they come from. */}
      <div className="space-y-6">
        <div className="grid gap-5 sm:grid-cols-2 sm:gap-10 [&_.display]:text-[32px] lg:[&_.display]:text-[40px]">
          <MintPrice price={price} />
          <Stat
            label="Borrowing limit"
            value={price.maxLtvBps === 0 ? "paused" : formatBps(price.maxLtvBps)}
            hint="How many dollars you can get for each 100 of bonds."
            testId="price-limit"
          />
        </div>
        <div className={`grid gap-5 sm:grid-cols-3 sm:gap-10 ${SECTION}`}>
          <Stat label="Official price, with interest added" value={price7(price.navAccrued)} unit="USD" hint="The issuer's last price plus the interest earned since." testId="price-accrued" />
          <Stat
            label="Market price (middle of 3 sources)"
            value={price.oracleMedian === null ? "unavailable" : price7(price.oracleMedian)}
            unit={price.oracleMedian === null ? undefined : "USD"}
            hint="Cross-check from three price sources"
            testId="price-median"
          />
          <Stat label="Official price age" value={formatAge(price.stalenessSecs)} hint={`Official price ${price7(price.nav)} USD, without interest`} testId="price-age" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-x-10 gap-y-7 lg:grid-cols-2 lg:items-start">
        <Oracles price={price} />
        <section className={SECTION}>
          <h2 className={SECTION_TITLE}>When an account in the vault can be closed</h2>
          <p className="mt-2 text-body leading-relaxed">
            The locked bonds are Treasury bonds, whose official price rises a little at a time. What can go wrong is that the
            information gets old, so Potosí reacts by lowering how many new PTSI dollars you can get. If what you owe ends up above
            that lower limit, you cannot get more dollars or take bonds out until you pay back or the limit rises, and that alone
            never closes an account. An account can be closed only if what it owes is above{" "}
            {formatBps(DEFAULT_PARAMS.closeLtvBps)} of its locked bonds&apos; value 24 hours or more after someone reported it above that line. A
            report can go on counting after the account recovers.
            A fall of the bond&apos;s price can cause that; a weekend or a missing price report cannot. Then anyone can pay back
            what it owes and take locked bonds worth that amount plus 2%.
          </p>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-x-10 gap-y-7 lg:grid-cols-2">
        <section className={SECTION}>
          <h2 className={`mb-2 ${SECTION_TITLE}`}>Price over a week</h2>
          <PriceChart points={week} now={chartNow} />
        </section>
        <section className={SECTION}>
          <h2 className={`mb-2 ${SECTION_TITLE}`}>Borrowing limit over the same week</h2>
          <LimitChart points={week} now={chartNow} />
        </section>
      </div>
      <p className="text-note text-muted">
        {mode === "mock" ? null : "The numbers above are live from testnet; the charts are not. "}
        Both charts show a simulated week with the issuer publishing as usual and all price sources healthy. In this simulation the
        market price repeats the official price without interest, so those two lines overlap.
      </p>
    </div>
  );
}
