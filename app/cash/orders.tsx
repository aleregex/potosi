"use client";

import type { PollarClient, RampOrder } from "@pollar/core";
import { useCallback, useEffect, useState } from "react";
import { useCopy } from "@/app/copy";
import { BUTTON, BUTTON_SHAPE } from "@/app/first/button-look";
import { useCopied } from "@/app/first/use-copied";
import { Chevron, Glyph } from "@/app/ui/icons";
import { Row } from "@/app/ui/primitives";
import { hashEnds, legFacts, orderEnds, orderText, type ChainHash } from "@/lib/cash";

/** How often the list of orders is read while the page is in view. */
const READ_EVERY_MS = 15_000;
const LISTED = 20;

/** Each list on the page: the home's stays under the sheet where an order is made. */
const lists = new Set<() => Promise<void>>();
/** Reads them all again, when something was done that changes them. */
export const readOrders = async (): Promise<void> => void (await Promise.all([...lists].map((read) => read())));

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
    lists.add(read);
    return () => {
      over = true;
      lists.delete(read);
      clearTimeout(timer);
    };
  }, [read]);
  return { orders, failed };
}

/** One order as Pollar tells it, with every transaction it has on a network. */
export function Order({ order }: { order: RampOrder }) {
  const { copy } = useCopy();
  const t = copy.cash.orders;
  return (
    <li data-testid="cash-order" className="flex min-w-0 flex-col gap-3 border border-edge bg-surface p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 className="text-body font-semibold">{t.direction[order.direction]}</h3>
        <p className="text-small font-semibold" data-testid="cash-order-state">{t.state[order.state]}</p>
      </div>
      <Details order={order} />
    </li>
  );
}

/** The same in one line, on the home. A press opens the rest under it. */
export function OrderLine({ order }: { order: RampOrder }) {
  const { copy, locale } = useCopy();
  const t = copy.cash.orders;
  const ends = orderEnds(order, locale);
  return (
    <li data-testid="cash-order" className="min-w-0 border-b border-line last:border-b-0">
      <details>
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 text-small outline-offset-[-3px] hover:bg-desk [&::-webkit-details-marker]:hidden">
          <Glyph name={order.direction === "ONRAMP" ? "receive" : "send"} className="size-4 shrink-0 text-muted" />
          <span className="sr-only">{t.direction[order.direction]}</span>
          <span data-testid="cash-order-amounts" className="min-w-0 flex-1 truncate font-medium tabular-nums">{ends === null ? t.direction[order.direction] : `${ends.paid} → ${ends.received}`}</span>
          <span className="shrink-0 text-note text-muted">
            <span data-testid="cash-order-state">{t.state[order.state]}</span>
            {" · "}
            <time dateTime={order.createdAt}>{new Date(order.createdAt).toLocaleDateString(locale, { day: "numeric", month: "numeric" })}</time>
          </span>
          <Chevron className="shrink-0 text-muted" />
        </summary>
        <div className="flex flex-col gap-3 px-3 pb-3">
          <Details order={order} />
        </div>
      </details>
    </li>
  );
}

function Details({ order }: { order: RampOrder }) {
  const { copy, locale } = useCopy();
  const t = copy.cash;
  const { state, copyIt, whole } = useCopied<HTMLPreElement>(orderText(order));
  return (
    <>
      <dl>
        <Row label={t.orders.id} value={<span className="break-all text-note">{order.id}</span>} />
        <Row label={t.orders.date} value={new Date(order.createdAt).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })} />
        {order.failure ? <Row label={t.orders.failure} value={<span className="break-all">{order.failure.code}</span>} /> : null}
      </dl>
      <ol className="flex flex-col gap-3">
        {order.legs.map((leg) => {
          const { paid, received, settled, hashes } = legFacts(leg);
          return (
            <li key={leg.index} className="min-w-0 text-small leading-[1.45]">
              <p className="font-medium">{t.orders.leg[leg.kind]}: {t.orders.status[leg.status]}</p>
              <p className="numeric break-words text-muted">{paid} → {received}{settled ? "" : ` (${t.orders.planned})`}</p>
              {hashes.length === 0 ? null : (
                <ul data-testid="cash-order-hashes" className="flex flex-col">
                  {hashes.map((one) => <li key={one.hash}><Hash {...one} /></li>)}
                </ul>
              )}
            </li>
          );
        })}
      </ol>
      <button type="button" onClick={() => void copyIt()} className={`${BUTTON_SHAPE} ${BUTTON.quiet}`}>{state === "copied" ? t.copied : t.orders.copy}</button>
      {state === "byHand" ? <pre ref={whole} className="whitespace-pre-wrap break-all text-note">{orderText(order)}</pre> : null}
    </>
  );
}

/** One transaction on its own line: its network and its two ends. All of it is in its title, and in what is copied. */
export function Hash({ hash, chain, url }: ChainHash) {
  const short = <span className="code">{hashEnds(hash)}</span>;
  const line = "flex min-h-9 w-fit items-center gap-2 text-note";
  if (url === null) return <p title={hash} className={line}>{short}</p>;
  return (
    <a href={url} title={hash} aria-label={`${chain} ${hash}`} target="_blank" rel="noreferrer" className={`${line} hover:text-positive`}>
      <span className="text-muted">{chain}</span>
      <span className="underline underline-offset-2">{short}</span>
      <span aria-hidden="true">↗</span>
    </a>
  );
}
