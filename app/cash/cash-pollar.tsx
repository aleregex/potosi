"use client";

/**
 * Bolivianos with the session of the app on mainnet: who is in, what the wallet
 * holds, and the app's own screens over Pollar's client (cash-flow.tsx).
 * Loaded on demand, like the client itself (app/pollar-mainnet-client.ts).
 */
import type { RampRoute, WalletInfo } from "@pollar/core";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { useCopied } from "@/app/first/use-copied";
import { pollarMainnetClient } from "@/app/pollar-mainnet-client";
import { usePotosi } from "@/app/potosi-provider";
import { Button, Notice, Row, SECTION, SECTION_TITLE } from "@/app/ui/primitives";
import { fill } from "@/lib/i18n";
import { formatExact } from "@/lib/potosi";
import { CashFlow } from "./cash-flow";
import { Head, type Side } from "./head";
import { Order, readOrders, useOrders } from "./orders";
import type { Ramps } from "./ramp";

const PollarWindow = dynamic(() => import("./pollar-window"), { ssr: false });

export interface CashProps {
  /** One side, chosen before getting here. Without it both are offered, and the account is shown. */
  only?: Side;
  /** An order to follow, instead of a new one. */
  orderId?: string;
  /** Said over the amount. */
  above?: ReactNode;
}

/** undefined until Pollar has restored the session, null where there is none. */
function useWallet(client: Ramps): WalletInfo | null | undefined {
  const { pollar } = usePotosi();
  const load = pollar?.load;
  const [wallet, setWallet] = useState<WalletInfo | null | undefined>(undefined);
  useEffect(() => {
    let over = false;
    const look = () => {
      if (!over) setWallet(client.getWallet());
    };
    let stop = () => {};
    // The app's own load first: it is what answers when Pollar asks before a signature (app/ui/pollar-question.tsx).
    void Promise.resolve(load?.())
      .then(() => client.ready())
      .catch(() => {})
      .then(() => {
        if (over) return;
        stop = client.onAuthStateChange(look);
        look();
      });
    return () => {
      over = true;
      stop();
    };
  }, [client, load]);
  return wallet;
}

export default function CashPollar({ apiKey, ...props }: CashProps & { apiKey: string }) {
  const t = useCopy().copy.cash;
  const [client] = useState<Ramps>(() => pollarMainnetClient(apiKey));
  const wallet = useWallet(client);
  const head = props.only === undefined ? null : <Head side={props.only} lead />;
  // The app itself ends the visit when Pollar's session is over.
  if (!wallet) return <>{head}<p role="status" data-testid="cash-waiting" className="text-small text-muted">{t.loading}</p></>;
  if (!wallet.address) return <>{head}<p role="status" data-testid="cash-no-wallet" className="text-small text-muted">{t.account.making}</p></>;
  // Another account starts over: nothing of the one before stays on the screen.
  return <Account key={wallet.address} {...props} client={client} apiKey={apiKey} wallet={wallet} />;
}

/** The ways that Pollar has for Bolivia on one side. The first is the one that is used. */
function useRoute(client: Ramps, side: Side) {
  const [found, setFound] = useState<{ side: Side; route: RampRoute | null } | null>(null);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let over = false;
    client.getRampRoutes(side === "buy" ? "ONRAMP" : "OFFRAMP").then(
      ({ routes }) => over || setFound({ side, route: routes[0] ?? null }),
      () => over || setFound({ side, route: null }),
    );
    return () => {
      over = true;
    };
  }, [client, side, turn]);
  const again = () => {
    setFound(null);
    setTurn((now) => now + 1);
  };
  return { found: found?.side === side ? found : null, again };
}

/** Whether Pollar will refuse to sign until there is a way to recover the wallet. No answer says nothing. */
function useRecovery(client: Ramps) {
  const [locked, setLocked] = useState(false);
  const look = useCallback(async () => {
    const state = await client.cosign.recovery.status().catch(() => null);
    setLocked(state !== null && state.required && !state.configured);
  }, [client]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- it is set when Pollar answers, not here
    void look();
  }, [look]);
  return { locked, look };
}

function Account({ client, apiKey, wallet, only, orderId, above }: CashProps & { client: Ramps; apiKey: string; wallet: WalletInfo }) {
  const { copy, locale } = useCopy();
  const t = copy.cash;
  const { address } = wallet;
  const { refresh, snapshot, readProblem } = usePotosi();
  const { orders, failed: unread } = useOrders(client);
  const [side, setSide] = useState<Side>(only ?? "buy");
  const { found, again } = useRoute(client, side);
  const { locked, look } = useRecovery(client);
  const [recovering, setRecovering] = useState(false);
  const [reading, setReading] = useState(false);
  const { state, copyIt, whole } = useCopied<HTMLAnchorElement>(address);

  // The network's own count, the same as on the home. Pollar's list of balances leaves out a network that it could not read, and its zero then is not one.
  const standing = snapshot?.account?.standing;
  const usdc = standing ? standing.usdc : snapshot !== null || readProblem ? null : undefined;

  const readAll = useCallback(async () => {
    setReading(true);
    refresh();
    await readOrders();
    setReading(false);
  }, [refresh]);
  const moved = useCallback(() => void readAll(), [readAll]);

  const notices = (
    <>
      {wallet.provisioning === "CREATING" ? <p role="status" className="text-small text-muted">{t.account.making}</p> : null}
      {wallet.provisioning === "FAILED" ? <Notice tone="warning" testId="cash-wallet-failed">{t.account.failed}</Notice> : null}
      {locked ? (
        <Notice tone="warning" title={t.recovery.title} testId="cash-recovery">
          <p>{t.recovery.text}</p>
          <Button variant="secondary" className="mt-2" onClick={() => setRecovering(true)}>{t.recovery.button}</Button>
        </Notice>
      ) : null}
      {recovering ? <PollarWindow apiKey={apiKey} task={{ kind: "recovery" }} onOver={() => { setRecovering(false); void look(); }} /> : null}
    </>
  );
  const list = (
    <section className={`${SECTION} flex min-w-0 flex-col gap-3`}>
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
  );
  const flow = found === null ? (
    <>
      {only ? <Head side={side} lead /> : null}
      <p role="status" className="text-small text-muted">{t.loading}</p>
    </>
  ) : found.route === null ? (
    <>
      {only ? <Head side={side} lead /> : null}
      <Notice tone="danger" title={t.unanswered.title} testId="cash-config-error">
        <p>{fill(t.unanswered.text, { site: window.location.origin })}</p>
        <Button variant="secondary" className="mt-2" onClick={again}>{t.again}</Button>
      </Notice>
    </>
  ) : (
    <CashFlow
      key={side}
      {...{ client, apiKey, side, address, usdc, orderId, above }}
      route={found.route}
      orders={orders ?? []}
      onMoved={moved}
      below={
        <>
          <p className="text-pretty text-note leading-[1.45] text-muted">{t.move.text}</p>
          {only ? list : null}
        </>
      }
    />
  );

  if (only) return <div className="flex min-w-0 flex-col gap-5">{notices}{flow}</div>;
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <section className={`${SECTION} flex min-w-0 flex-col gap-3`}>
        <h2 className={SECTION_TITLE}>{t.account.title}</h2>
        <dl>
          <Row label={t.account.address} value={<a ref={whole} data-testid="cash-address" className="break-all underline" href={`https://stellar.expert/explorer/public/account/${address}`} target="_blank" rel="noreferrer">{address}</a>} />
          <Row label={t.account.balance} value={<span data-testid="cash-account-balance">{usdc === undefined ? "…" : usdc === null ? t.account.unread : `${formatExact(usdc, locale)} USDC`}</span>} />
        </dl>
        {notices}
        <Button variant="secondary" className="self-start" onClick={() => void copyIt()}>{state === "copied" ? t.copied : t.account.copy}</Button>
      </section>
      <section className={`${SECTION} flex min-w-0 flex-col gap-4`}>
        <h2 className={SECTION_TITLE}>{t.move.title}</h2>
        <div role="group" aria-label={t.move.title} className="grid grid-cols-2 gap-2">
          {(["buy", "sell"] as const).map((one) => (
            <Button key={one} variant="secondary" data-testid={`cash-${one}`} aria-pressed={side === one} className="aria-pressed:bg-ink aria-pressed:text-paper aria-pressed:hover:bg-ink" onClick={() => setSide(one)}>
              {t.move[one]}
            </Button>
          ))}
        </div>
        {flow}
      </section>
      {list}
    </div>
  );
}
