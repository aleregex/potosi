"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import type { PollarClient } from "@pollar/core";
import { useCopy } from "@/app/copy";
import { BUTTON, BUTTON_SHAPE } from "@/app/first/button-look";
import { usePotosi } from "@/app/potosi-provider";
import { goToMainnet } from "@/app/ui/network-switch";
import { Notice } from "@/app/ui/primitives";
import { cashKey, isOpen, orderEnds, orderPath } from "@/lib/cash";
import { mainnetOn } from "@/lib/potosi";
import type { CashProps } from "./cash-pollar";
import { Head } from "./head";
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
export function LocalMoney(props: CashProps) {
  const way = useWayIn(props);
  if (way.ready !== null) return way.ready;
  return (
    <>
      {props.only === undefined ? null : <Head side={props.only} lead />}
      {props.above}
      {way.missing}
    </>
  );
}

/** The screens, or what keeps this visitor from them. */
function useWayIn(props: CashProps): { ready: ReactNode; missing: ReactNode } {
  const { copy } = useCopy();
  const { mode, account, client, pollar, leave } = usePotosi();
  const router = useRouter();
  const t = copy.cash;
  const key = cashKey();
  if (key === null) {
    return { ready: null, missing: (
      <Notice tone="warning" title={t.missing.title} testId="cash-missing">
        {t.missing.text} <code className="break-all font-mono text-note">NEXT_PUBLIC_POLLAR_MAINNET_PUBLISHABLE_KEY</code>
      </Notice>
    ) };
  }
  if (mode !== "mainnet") {
    return { ready: null, missing: (
      <div data-testid="cash-not-here" className="flex flex-col gap-3">
        <p className="text-body leading-[1.45]">{mainnetOn() ? t.ways.only : copy.network.off}</p>
        {mainnetOn() ? <button type="button" data-testid="cash-go-mainnet" onClick={goToMainnet} className={`${BUTTON_SHAPE} ${BUTTON.primary}`}>{t.ways.go}</button> : null}
      </div>
    ) };
  }
  if (client === null) return { ready: null, missing: <Loading /> };
  if (account === null) {
    return { ready: null, missing: (
      <div data-testid="cash-nobody" className="flex flex-col gap-3">
        <p className="text-body leading-[1.45]">{t.signIn.text}</p>
        <Link href="/login" className={`${BUTTON_SHAPE} ${BUTTON.primary}`}>{t.signIn.button}</Link>
      </div>
    ) };
  }
  if (!pollar?.active) {
    return { ready: null, missing: (
      <div data-testid="cash-other-wallet" className="flex flex-col gap-3">
        <p className="text-pretty text-body leading-[1.45]">{t.otherWallet.text}</p>
        <button type="button" className={`${BUTTON_SHAPE} ${BUTTON.primary}`} onClick={() => void leave().then(() => router.push("/login"))}>{t.otherWallet.button}</button>
      </div>
    ) };
  }
  return { ready: <CashPollar apiKey={key} {...props} />, missing: null };
}

/** How many orders the home shows. All of them are where they are made. */
const LAST = 3;

/** The orders in bolivianos on the home, whenever there is one: an order that waits must not be found only by opening a form. */
export function HomeOrders({ open }: { open: (path: string, from: HTMLElement) => void }) {
  const { mode, pollar } = usePotosi();
  const key = cashKey();
  return mode === "mainnet" && pollar?.active && key !== null ? <LastOrders apiKey={key} open={open} /> : null;
}

function LastOrders({ apiKey, open }: { apiKey: string; open: (path: string, from: HTMLElement) => void }) {
  const { copy, locale } = useCopy();
  const { orders: t, flow } = copy.cash;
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
  const going = orders?.filter(isOpen) ?? [];
  return (
    <section data-testid="home-orders" className="flex flex-col gap-2">
      <h2 className="text-lead font-semibold">{t.home}</h2>
      {failed ? <p className="text-small text-muted">{t.unread}</p> : null}
      {going.map((order) => {
        const ends = orderEnds(order, locale);
        return (
          <div key={order.id} data-testid="home-order-open" className="flex min-w-0 flex-col gap-3 border border-edge bg-surface p-3">
            <div className="min-w-0">
              <p className="text-body font-semibold">{flow.title[order.direction]}</p>
              <p className="numeric break-words text-small text-muted">{ends === null ? "" : `${ends.paid} → ${ends.received} · `}{t.state[order.state]}</p>
            </div>
            <button type="button" data-testid="home-order-go" onClick={(event) => open(orderPath(order), event.currentTarget)} className={`${BUTTON_SHAPE} ${BUTTON.primary}`}>{flow.resume.button}</button>
          </div>
        );
      })}
      {orders === null || orders.length === 0 ? null : (
        <ul className="border border-edge bg-surface">
          {orders.slice(0, LAST).map((order) => <OrderLine key={order.id} order={order} />)}
        </ul>
      )}
    </section>
  );
}
