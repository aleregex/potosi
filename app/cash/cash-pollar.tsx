"use client";

/**
 * Pollar on mainnet, for /cash only. With app/pollar-client.ts, the one file of
 * the published app that imports Pollar's packages, and like it loaded on demand.
 */
import "@pollar/react/styles.css";
import { Networks } from "@creit.tech/stellar-wallets-kit";
import { PollarClient, type RampDirection, type RampOrder } from "@pollar/core";
import { PollarProvider, RampWidget, usePollar, useWalletAvailable, type RampModalOptions } from "@pollar/react";
import { stellarWalletsKitAdapters } from "@pollar/stellar-wallets-kit-adapter";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useCopy } from "@/app/copy";
import { useCopied } from "@/app/first/use-copied";
import { openGoogle } from "@/app/pollar-client";
import { Button, Notice, Row, SECTION, SECTION_TITLE, TEXT_LINK } from "@/app/ui/primitives";
import { USDC, bolivianRoutes, legFacts, orderText } from "@/lib/cash";
import { fill } from "@/lib/i18n";
import look from "./cash.module.css";

/** How often the list of orders is read while the page is in view. */
const READ_EVERY_MS = 15_000;
const LISTED = 20;

/** Pollar's client, which offers its window only bolivianos and USDC on Stellar. What an order costs and gives is Pollar's answer, untouched. */
class BolivianClient extends PollarClient {
  override async getRampRoutes(direction: RampDirection) {
    const answer = await super.getRampRoutes(direction);
    return { ...answer, routes: bolivianRoutes(direction, answer.routes) };
  }
}

let made: { apiKey: string; client: PollarClient } | null = null;

/** One client for each visit: it holds the session and its timers, whatever page is on screen. */
function clientFor(apiKey: string): PollarClient {
  if (made?.apiKey !== apiKey) {
    made = {
      apiKey,
      client: new BolivianClient({
        apiKey,
        // The stricter of this and the dashboard's setting decides. An order asks for its own yes whatever they say.
        confirmation: "auto",
        walletAdapters: stellarWalletsKitAdapters({ network: Networks.PUBLIC, logLevel: "warn" }),
        logLevel: "warn",
        openAuthUrl: openGoogle,
      }),
    };
  }
  return made.client;
}

export default function CashPollar({ apiKey }: { apiKey: string }) {
  const { locale } = useCopy();
  const [client] = useState(() => clientFor(apiKey));
  return (
    <div className={`flex flex-col gap-6 ${look.pollar}`}>
      <PollarProvider client={client} language={locale}>
        <Cash />
      </PollarProvider>
    </div>
  );
}

function Cash() {
  const t = useCopy().copy.cash;
  const { configStatus, retryConfig, isAuthenticated, wallet, openLoginModal } = usePollar();
  if (!isAuthenticated) {
    return (
      <section className="flex flex-col gap-3">
        <p className="text-pretty text-body leading-[1.45]">{t.enter.text}</p>
        {configStatus === "error" ? (
          <Notice tone="danger" title={t.unanswered.title} testId="cash-config-error">
            <p>{fill(t.unanswered.text, { site: window.location.origin })}</p>
            <Button variant="secondary" className="mt-2" onClick={retryConfig}>{t.again}</Button>
          </Notice>
        ) : (
          <Button data-testid="cash-enter" pending={configStatus === "loading"} disabled={configStatus !== "ready"} onClick={openLoginModal}>{t.enter.button}</Button>
        )}
      </section>
    );
  }
  if (!wallet?.address) return <p role="status" data-testid="cash-no-wallet" className="text-small text-muted">{t.account.making}</p>;
  // Another account starts over: nothing of the one before stays on the screen.
  return <Account key={wallet.address} address={wallet.address} making={wallet.provisioning === "CREATING"} failed={wallet.provisioning === "FAILED"} />;
}

function useOrders() {
  const { getClient } = usePollar();
  const [orders, setOrders] = useState<RampOrder[] | null>(null);
  const [failed, setFailed] = useState(false);
  const read = useCallback(async () => {
    try {
      const page = await getClient().listRampOrders({ limit: LISTED });
      setOrders(page.orders);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [getClient]);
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

function Account({ address, making, failed }: { address: string; making: boolean; failed: boolean }) {
  const { copy, locale } = useCopy();
  const t = copy.cash;
  const { logout, recoveryLocked, openRecoveryModal, refreshWalletBalance, walletBalance } = usePollar();
  const balance = useWalletAvailable(USDC);
  const { orders, failed: unread, read } = useOrders();
  const [reading, setReading] = useState(false);
  const { state, copyIt, whole } = useCopied<HTMLAnchorElement>(address);

  const readAll = useCallback(async () => {
    setReading(true);
    await Promise.allSettled([read(), refreshWalletBalance()]);
    setReading(false);
  }, [read, refreshWalletBalance]);
  // Each press opens the window again on its side, also where the window itself had gone to the other one.
  const [side, setSide] = useState<{ direction: "buy" | "sell"; press: number }>({ direction: "buy", press: 0 });
  // Where the window opens. Its client has no other country, currency or asset.
  const initial = useMemo<RampModalOptions>(
    () => ({ direction: side.direction, country: "BO", fiat: "BOB", rail: side.direction === "buy" ? "QR" : "ACH", asset: USDC.code, chain: USDC.chain, onSuccess: () => void readAll() }),
    [side.direction, readAll],
  );

  return (
    <>
      <section className={`${SECTION} flex flex-col gap-3`}>
        <h2 className={SECTION_TITLE}>{t.account.title}</h2>
        <dl>
          <Row label={t.account.address} value={<a ref={whole} data-testid="cash-address" className="break-all underline" href={`https://stellar.expert/explorer/public/account/${address}`} target="_blank" rel="noreferrer">{address}</a>} />
          <Row label={t.account.balance} value={<span data-testid="cash-balance">{balance === null || walletBalance.step === "error" ? t.account.unread : balance === undefined ? "…" : `${balance} USDC`}</span>} />
        </dl>
        {making ? <p role="status" className="text-small text-muted">{t.account.making}</p> : null}
        {failed ? <Notice tone="warning" testId="cash-wallet-failed">{t.account.failed}</Notice> : null}
        {recoveryLocked ? (
          <Notice tone="warning" title={t.recovery.title} testId="cash-recovery">
            <p>{t.recovery.text}</p>
            <Button variant="secondary" className="mt-2" onClick={openRecoveryModal}>{t.recovery.button}</Button>
          </Notice>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void copyIt()}>{state === "copied" ? t.copied : t.account.copy}</Button>
          <Button variant="ghost" data-testid="cash-leave" onClick={logout}>{t.account.leave}</Button>
        </div>
      </section>

      <section className={`${SECTION} flex flex-col gap-3`}>
        <h2 className={SECTION_TITLE}>{t.move.title}</h2>
        <p className="text-pretty text-small leading-[1.45] text-muted">{t.move.text}</p>
        <div role="group" aria-label={t.move.title} className="grid grid-cols-2 gap-2">
          {(["buy", "sell"] as const).map((direction) => (
            <Button
              key={direction}
              variant="secondary"
              data-testid={`cash-${direction}`}
              aria-pressed={side.direction === direction}
              className="aria-pressed:bg-ink aria-pressed:text-paper aria-pressed:hover:bg-ink"
              onClick={() => setSide(({ press }) => ({ direction, press: press + 1 }))}
            >
              {t.move[direction]}
            </Button>
          ))}
        </div>
        <RampWidget key={side.press} inline language={locale} initial={initial} onClose={() => {}} />
        <p className="text-pretty text-note leading-[1.45] text-muted">{t.move.bank}</p>
      </section>

      <section className={`${SECTION} flex flex-col gap-3`}>
        <div className="flex items-center justify-between gap-3">
          <h2 className={SECTION_TITLE}>{t.orders.title}</h2>
          <Button variant="secondary" pending={reading} disabled={reading} onClick={() => void readAll()}>{t.orders.read}</Button>
        </div>
        {unread ? <Notice tone="warning" testId="cash-orders-unread">{t.orders.unread}</Notice> : null}
        {orders === null ? null : orders.length === 0 ? (
          <p className="text-small text-muted">{t.orders.none}</p>
        ) : (
          <ul className="flex flex-col gap-4">
            {orders.map((order) => <Order key={order.id} order={order} />)}
          </ul>
        )}
      </section>
    </>
  );
}

/** One order as Pollar tells it, with every transaction it has on a network. */
function Order({ order }: { order: RampOrder }) {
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
