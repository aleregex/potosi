"use client";

/**
 * Pollar's window for bolivianos, with what has to be known beside it. It uses
 * the session of the app on mainnet, so whoever is in here is in everywhere.
 * Loaded on demand, like the client itself (app/pollar-mainnet-client.ts).
 */
import "@pollar/react/styles.css";
import type { PendingConfirmation } from "@pollar/core";
import { PollarProvider, RampWidget, usePollar, useWalletAvailable, type RampModalOptions } from "@pollar/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useCopy } from "@/app/copy";
import { pollarAsksItself } from "@/app/first/agreed";
import { useCopied } from "@/app/first/use-copied";
import { pollarMainnetClient } from "@/app/pollar-mainnet-client";
import { usePotosi } from "@/app/potosi-provider";
import { Button, Notice, Row, SECTION, SECTION_TITLE } from "@/app/ui/primitives";
import { USDC } from "@/lib/cash";
import { fill } from "@/lib/i18n";
import look from "./cash.module.css";
import { Order, useOrders } from "./orders";

export type Side = "buy" | "sell";

/** `only`: one side, chosen before getting here. Without it both are offered, and the account is shown. */
export default function CashPollar({ apiKey, only }: { apiKey: string; only?: Side }) {
  const { locale } = useCopy();
  const [client] = useState(() => pollarMainnetClient(apiKey));
  useEffect(() => {
    const ended = pollarAsksItself();
    let waiting: PendingConfirmation[] = [];
    const stop = client.onConfirmationRequest((pending) => (waiting = pending));
    return () => {
      stop();
      // What was asked here and not answered is a no: it must not wait to be taken for the next operation of the app.
      waiting.forEach((one) => one.reject());
      ended();
    };
  }, [client]);
  return (
    <div className={`flex flex-col gap-6 ${look.pollar}`}>
      <PollarProvider client={client} language={locale}>
        <Cash only={only} />
      </PollarProvider>
    </div>
  );
}

function Cash({ only }: { only?: Side }) {
  const t = useCopy().copy.cash;
  const { configStatus, retryConfig, isAuthenticated, wallet } = usePollar();
  if (configStatus === "error") {
    return (
      <Notice tone="danger" title={t.unanswered.title} testId="cash-config-error">
        <p>{fill(t.unanswered.text, { site: window.location.origin })}</p>
        <Button variant="secondary" className="mt-2" onClick={retryConfig}>{t.again}</Button>
      </Notice>
    );
  }
  // The app itself ends the visit when Pollar's session is over.
  if (!isAuthenticated) return <p role="status" data-testid="cash-waiting" className="text-small text-muted">{t.loading}</p>;
  if (!wallet?.address) return <p role="status" data-testid="cash-no-wallet" className="text-small text-muted">{t.account.making}</p>;
  // Another account starts over: nothing of the one before stays on the screen.
  return <Account key={wallet.address} only={only} address={wallet.address} making={wallet.provisioning === "CREATING"} failed={wallet.provisioning === "FAILED"} />;
}

function Account({ address, making, failed, only }: { address: string; making: boolean; failed: boolean; only?: Side }) {
  const { copy, locale } = useCopy();
  const t = copy.cash;
  const { refresh } = usePotosi();
  const { getClient, recoveryLocked, openRecoveryModal, refreshWalletBalance, walletBalance } = usePollar();
  const balance = useWalletAvailable(USDC);
  const [client] = useState(getClient);
  const { orders, failed: unread, read } = useOrders(client);
  const [reading, setReading] = useState(false);
  const { state, copyIt, whole } = useCopied<HTMLAnchorElement>(address);

  const readAll = useCallback(async () => {
    setReading(true);
    // What the home says of the same account too.
    refresh();
    await Promise.allSettled([read(), refreshWalletBalance()]);
    setReading(false);
  }, [read, refresh, refreshWalletBalance]);
  // Each press opens the window again on its side, also where the window itself had gone to the other one.
  const [side, setSide] = useState<{ direction: Side; press: number }>({ direction: only ?? "buy", press: 0 });
  // Where the window opens. Its client has no other country, currency or asset.
  const initial = useMemo<RampModalOptions>(
    () => ({ direction: side.direction, country: "BO", fiat: "BOB", rail: side.direction === "buy" ? "QR" : "ACH", asset: USDC.code, chain: USDC.chain, onSuccess: () => void readAll() }),
    [side.direction, readAll],
  );
  const available = <Row label={t.account.balance} value={<span data-testid="cash-balance">{balance === null || walletBalance.step === "error" ? t.account.unread : balance === undefined ? "…" : `${balance} USDC`}</span>} />;

  return (
    <>
      <section className={only ? "flex flex-col gap-3" : `${SECTION} flex flex-col gap-3`}>
        {only ? null : <h2 className={SECTION_TITLE}>{t.account.title}</h2>}
        <dl>
          {only ? null : <Row label={t.account.address} value={<a ref={whole} data-testid="cash-address" className="break-all underline" href={`https://stellar.expert/explorer/public/account/${address}`} target="_blank" rel="noreferrer">{address}</a>} />}
          {available}
        </dl>
        {making ? <p role="status" className="text-small text-muted">{t.account.making}</p> : null}
        {failed ? <Notice tone="warning" testId="cash-wallet-failed">{t.account.failed}</Notice> : null}
        {recoveryLocked ? (
          <Notice tone="warning" title={t.recovery.title} testId="cash-recovery">
            <p>{t.recovery.text}</p>
            <Button variant="secondary" className="mt-2" onClick={openRecoveryModal}>{t.recovery.button}</Button>
          </Notice>
        ) : null}
        {only ? null : <Button variant="secondary" className="self-start" onClick={() => void copyIt()}>{state === "copied" ? t.copied : t.account.copy}</Button>}
      </section>

      <section className={only ? "flex flex-col gap-3" : `${SECTION} flex flex-col gap-3`}>
        {only ? null : (
          <>
            <h2 className={SECTION_TITLE}>{t.move.title}</h2>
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
          </>
        )}
        <RampWidget key={side.press} inline language={locale} initial={initial} onClose={() => {}} />
        <p className="text-pretty text-note leading-[1.45] text-muted">{t.move.text}</p>
        {side.direction === "sell" ? <p className="text-pretty text-note leading-[1.45] text-muted">{t.move.bank}</p> : null}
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
