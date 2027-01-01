"use client";

import type { PollarClient, RampOrder } from "@pollar/core";
import { useCallback, useEffect, useState } from "react";
import { useCopy } from "@/app/copy";
import { useCopied } from "@/app/first/use-copied";
import { Button, Row, TEXT_LINK } from "@/app/ui/primitives";
import { legFacts, orderText } from "@/lib/cash";

/** How often the list of orders is read while the page is in view. */
const READ_EVERY_MS = 15_000;
const LISTED = 20;

/** The orders of whoever is signed in, as Pollar tells them. Nothing of them is kept in the browser. null while there is no client. */
export function useOrders(client: Pick<PollarClient, "ready" | "listRampOrders"> | null) {
  const [orders, setOrders] = useState<RampOrder[] | null>(null);
  const [failed, setFailed] = useState(false);
  const read = useCallback(async () => {
    if (client === null) return;
    try {
      await client.ready();
      const page = await client.listRampOrders({ limit: LISTED });
      setOrders(page.orders);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [client]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over = false;
    const turn = async () => {
      if (!document.hidden) await read();
      if (!over) timer = setTimeout(turn, READ_EVERY_MS);
    };
    void turn();
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [read]);
  return { orders, failed, read };
}

/** One order as Pollar tells it, with every transaction it has on a network. */
export function Order({ order }: { order: RampOrder }) {
  const { copy, locale } = useCopy();
  const t = copy.cash;
  const { state, copyIt, whole } = useCopied<HTMLPreElement>(orderText(order));
  return (
    <li data-testid="cash-order" className="flex flex-col gap-3 border border-edge bg-surface p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="text-body font-semibold">{t.orders.direction[order.direction]}</h3>
        <p className="text-small font-semibold" data-testid="cash-order-state">{t.orders.state[order.state]}</p>
      </div>
      <dl>
        <Row label={t.orders.id} value={<span className="break-all">{order.id}</span>} />
        <Row label={t.orders.date} value={new Date(order.createdAt).toLocaleString(locale)} />
        {order.failure ? <Row label={t.orders.failure} value={<span className="break-all">{order.failure.code}</span>} /> : null}
      </dl>
      <ol className="flex flex-col gap-3 border-t border-line pt-3">
        {order.legs.map((leg) => {
          const { paid, received, settled, hashes } = legFacts(leg);
          return (
            <li key={leg.index} className="text-small leading-[1.45]">
              <p className="font-medium">{t.orders.leg[leg.kind]}: {t.orders.status[leg.status]}</p>
              <p className="numeric text-muted">{paid} → {received}{settled ? "" : ` (${t.orders.planned})`}</p>
              {hashes.map(({ hash, url }) =>
                url === null ? <p key={hash} className="numeric break-all text-note">{hash}</p> : (
                  <a key={hash} className={`${TEXT_LINK} numeric break-all`} href={url} target="_blank" rel="noreferrer">{hash}</a>
                ),
              )}
            </li>
          );
        })}
      </ol>
      <Button variant="secondary" className="self-start" onClick={() => void copyIt()}>{state === "copied" ? t.copied : t.orders.copy}</Button>
      {state === "byHand" ? <pre ref={whole} className="whitespace-pre-wrap break-all text-note">{orderText(order)}</pre> : null}
    </li>
  );
}
