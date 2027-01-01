"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { PollarClient } from "@pollar/core";
import { useCopy } from "@/app/copy";
import { BUTTON, BUTTON_SHAPE } from "@/app/first/button-look";
import { usePotosi } from "@/app/potosi-provider";
import { goToMainnet } from "@/app/ui/network-switch";
import { Notice } from "@/app/ui/primitives";
import { cashKey } from "@/lib/cash";
import { mainnetOn } from "@/lib/potosi";
import { OrderLine, useOrders } from "./orders";

function Loading() {
  return <p role="status" className="text-small text-muted">{useCopy().copy.cash.loading}</p>;
}

/** Pollar's client reads the browser's storage as it starts, and its code is only for who opens this. */
const CashPollar = dynamic(() => import("./cash-pollar"), { ssr: false, loading: Loading });

/**
 * Bolivianos for USDC and back. It is real money, so it takes mainnet and the
 * account that is signed in there through Pollar, which makes the payments.
 * Where one of them is missing, this says which and how to get it.
 */
export function LocalMoney({ only }: { only?: "buy" | "sell" }) {
  const { copy } = useCopy();
  const { mode, account, client, pollar, leave } = usePotosi();
  const router = useRouter();
  const t = copy.cash;
  const key = cashKey();
  if (key === null) {
    return (
      <Notice tone="warning" title={t.missing.title} testId="cash-missing">
        {t.missing.text} <code className="break-all font-mono text-note">NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY</code>
      </Notice>
    );
  }
  if (mode !== "mainnet") {
    return (
      <div data-testid="cash-not-here" className="flex flex-col gap-3">
        <p className="text-body leading-[1.45]">{mainnetOn() ? t.ways.only : copy.network.off}</p>
        {mainnetOn() ? <button type="button" data-testid="cash-go-mainnet" onClick={goToMainnet} className={`${BUTTON_SHAPE} ${BUTTON.primary}`}>{t.ways.go}</button> : null}
      </div>
    );
  }
  if (client === null) return <Loading />;
  if (account === null) {
    return (
      <div data-testid="cash-nobody" className="flex flex-col gap-3">
        <p className="text-body leading-[1.45]">{t.signIn.text}</p>
        <Link href="/login" className={`${BUTTON_SHAPE} ${BUTTON.primary}`}>{t.signIn.button}</Link>
      </div>
    );
  }
  if (!pollar?.active) {
    return (
      <div data-testid="cash-other-wallet" className="flex flex-col gap-3">
        <p className="text-pretty text-body leading-[1.45]">{t.otherWallet.text}</p>
        <button type="button" className={`${BUTTON_SHAPE} ${BUTTON.primary}`} onClick={() => void leave().then(() => router.push("/login"))}>{t.otherWallet.button}</button>
      </div>
    );
  }
  return <CashPollar apiKey={key} only={only} />;
}

/** How many orders the home shows. All of them are where they are made. */
const LAST = 3;

/** The orders in bolivianos on the home, whenever there is one: an order that waits must not be found only by opening a form. */
export function HomeOrders() {
  const { mode, pollar } = usePotosi();
  const key = cashKey();
  return mode === "mainnet" && pollar?.active && key !== null ? <LastOrders apiKey={key} /> : null;
}

function LastOrders({ apiKey }: { apiKey: string }) {
  const t = useCopy().copy.cash.orders;
  const [client, setClient] = useState<PollarClient | null>(null);
  useEffect(() => {
    let over = false;
    void import("@/app/pollar-mainnet-client").then(
      ({ pollarMainnetClient }) => {
        if (!over) setClient(pollarMainnetClient(apiKey));
      },
      () => {},
    );
    return () => {
      over = true;
    };
  }, [apiKey]);
  const { orders, failed } = useOrders(client);
  if (orders === null ? !failed : orders.length === 0) return null;
  return (
    <section data-testid="home-orders" className="flex flex-col gap-2">
      <h2 className="text-lead font-semibold">{t.home}</h2>
      {failed ? <p className="text-small text-muted">{t.unread}</p> : null}
      {orders === null || orders.length === 0 ? null : (
        <ul className="border border-edge bg-surface">
          {orders.slice(0, LAST).map((order) => <OrderLine key={order.id} order={order} />)}
        </ul>
      )}
    </section>
  );
}
