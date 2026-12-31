"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePotosi } from "@/app/potosi-provider";
import { Button, Notice, SECTION_TITLE, Skeleton, TEXT_LINK } from "@/app/ui/primitives";
import { PTSI_SYMBOL, describeRate, formatAmount, type MarketPrice } from "@/lib/potosi";

/**
 * The pool's reading, taken again after every new snapshot. A failed reading
 * leaves the last one in place. It is separate from the snapshot, so that a
 * pool that cannot be read does not take the vault's numbers with it.
 */
function useMarket() {
  const { client, snapshot } = usePotosi();
  const [market, setMarket] = useState<MarketPrice | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (client === null) return;
    let replaced = false;
    client.marketPrice().then(
      (next) => {
        if (replaced) return;
        setMarket(next);
        setFailed(false);
      },
      () => {
        if (!replaced) setFailed(true);
      },
    );
    return () => {
      replaced = true;
    };
  }, [client, snapshot, attempt]);

  const retry = () => {
    setFailed(false);
    setAttempt((count) => count + 1);
  };
  return { market, failed, retry };
}

function Pool({ market }: { market: Extract<MarketPrice, { available: true }> }) {
  const { rate, difference, side } = describeRate(market.price);
  return (
    <>
      <p
        className={`display mt-1 break-words text-title ${market.ok ? "text-positive" : "text-danger"}`}
        data-testid="market-rate"
        data-state={market.ok ? "near" : "far"}
      >
        1 {PTSI_SYMBOL} = {rate} USDC
      </p>
      <p className="text-small">
        <span data-testid="market-difference">{side === "at" ? "at 1 dollar" : `${difference} ${side} 1 dollar`}</span>
        {", "}
        <span className="font-semibold" data-testid="market-state">
          {market.ok ? "within 1% of 1 dollar" : "more than 1% from 1 dollar"}
        </span>
      </p>
      <p className="mt-1 text-small text-muted" data-testid="market-pool">
        {formatAmount(market.ptsiReserve)} {PTSI_SYMBOL} and {formatAmount(market.usdcReserve)} USDC in the pool
      </p>
      {market.ok ? null : (
        <div className="mt-3">
          <Notice tone="warning" testId="market-warning">
            {PTSI_SYMBOL} is trading {difference} {side} 1 dollar in the pool. Swapping {PTSI_SYMBOL} for bonds at the
            vault still gives the official price.
          </Notice>
        </div>
      )}
    </>
  );
}

/** Where PTSI can be used, and what it is worth there. It only reads. */
export function MarketCard() {
  const { market, failed, retry } = useMarket();

  return (
    <section data-testid="market-card">
      <h2 className={SECTION_TITLE}>Where you can use your dollars</h2>
      <ul className="mt-3 space-y-4">
        <li>
          <h3 className="text-small font-semibold">Swap for USDC on Soroswap</h3>
          {market?.available ? <Pool market={market} /> : null}
          {market?.available === false ? (
            <p className="mt-1 text-small text-muted" data-testid="market-unavailable">
              There is no pool to read right now.
            </p>
          ) : null}
          {market === null && !failed ? (
            <>
              <p className="mt-1 text-small text-muted" role="status" data-testid="market-loading">
                Reading the pool…
              </p>
              <Skeleton className="mt-2 h-7 w-48 max-w-full" />
            </>
          ) : null}
          {failed ? (
            <div className="mt-2">
              <Notice tone="warning" testId="market-problem">
                <p>Could not read the pool. Try again.</p>
                <Button variant="secondary" className="mt-2" onClick={retry} data-testid="market-retry">
                  Try again
                </Button>
              </Notice>
            </div>
          ) : null}
        </li>
        <li>
          <h3 className="text-small font-semibold">Lend on Blend</h3>
          <p className="mt-1 text-small text-muted" data-testid="market-lending">
            A test pool lends USDC against PTSI.
          </p>
          <Link href="/lend" className={TEXT_LINK}>
            Supply and borrow on the Lending screen
          </Link>
        </li>
      </ul>
    </section>
  );
}
