"use client";

import Link from "next/link";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Glyph, Next } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";
import { addressEnds } from "@/lib/potosi";
import { TESTNET_DEPLOYMENT, contractUrl } from "@/lib/potosi/soroban/deployment";
import { CENT, useFigures } from "./figures";
import { OperationDays, OperationsLoading } from "./operations";
import { PlaceButton, PlaceFigure, PlaceScreen, type AtPlaceNow } from "./place-screen";
import { useCopied } from "./use-copied";

/** How many movements the place shows. The rest are in the full list. */
export const LAST = 20;

/** The third place: the dollars and where they are, sending and receiving them, and everything the account did. */
export function AccountScreen() {
  return (
    <PlaceScreen path="/account">
      {(now) => ({
        figure: <Held now={now} />,
        buttons: <Buttons now={now} />,
        after: (
          <>
            <Tokens />
            <Movements now={now} />
          </>
        ),
      })}
    </PlaceScreen>
  );
}

function Held({ now }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { money } = useFigures();
  const { mode, wallet, passkey, pollar } = usePotosi();
  const { address, balances } = now.visit.account;
  const t = copy.money;
  // What holds the account, by the way the person came in.
  const name = pollar?.active === "wallet" ? pollar.walletName : wallet?.active ? wallet.name : null;
  const own = pollar?.active === "wallet" || wallet?.active === true;
  const where = own ? (name === null ? t.where.wallet : fill(t.where.named, { name })) : pollar?.active || passkey?.active ? t.where.potosi : t.where.browser;
  const about = (
    <>
      <p>
        {t.about} <strong className="font-semibold">{t.ticker}</strong>. {mode === "testnet" ? t.aboutContract : mode === "mock" ? t.aboutSimulated : null}
      </p>
      {mode === "testnet" ? <Contract id={TESTNET_DEPLOYMENT.ptsi} /> : null}
      {pollar?.active ? (
        <p data-testid="account-custody">
          {t.through} {t.custody[pollar.active]}
        </p>
      ) : null}
    </>
  );
  return (
    <PlaceFigure now={now} title={t.title} about={about} testId="held" figure={money(balances.ptsi)}>
      <p className="text-body leading-[1.4] text-muted" data-testid="held-where">
        <span role="group" aria-label={address} title={address} className="code">
          {addressEnds(address)}
        </span>
        {" · "}
        {where}
      </p>
    </PlaceFigure>
  );
}

const LINK = "inline-flex min-h-11 w-fit items-center underline underline-offset-2 hover:text-positive";

/** The contract of the dollars, whole, to copy or to look up. */
function Contract({ id }: { id: string }) {
  const { copy } = useCopy();
  const { state, copyIt, whole } = useCopied<HTMLParagraphElement>(id);
  const t = copy.money;
  return (
    <div className="flex flex-col">
      <p ref={whole} data-testid="ptsi-contract" className="code select-text break-all">
        {id}
      </p>
      <button type="button" data-testid="ptsi-copy" onClick={() => void copyIt()} className={`${LINK} text-left`}>
        <span aria-live="polite">{state === "copied" ? t.contractCopied : t.copyContract}</span>
      </button>
      {state === "byHand" ? <p role="status">{t.contractByHand}</p> : null}
      <a href={contractUrl(id)} target="_blank" rel="noopener noreferrer" data-testid="ptsi-explorer" className={LINK}>
        {t.explorer}
      </a>
    </div>
  );
}

/** That the dollars, the bond and the desk's USDC are three tokens, each with its contract where there is one. */
function Tokens() {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const t = copy.money;
  const { ptsi, bond, desk } = TESTNET_DEPLOYMENT;
  const tokens = [
    { key: "ptsi", name: t.ticker, what: t.dollars, id: ptsi },
    { key: "tbond", name: t.bondName, what: t.bond, id: bond },
    { key: "tusdc", name: t.usdcName, what: t.usdc, id: desk?.usdc },
  ];
  return (
    <section data-testid="tokens" className="flex flex-col gap-1">
      <h2 className="text-lead font-semibold">{t.tokensTitle}</h2>
      <ul className="flex flex-col">
        {tokens.map(({ key, name, what, id }) => (
          <li key={key} data-testid={`token-${key}`} className="flex min-h-11 items-center justify-between gap-3 border-t border-line py-1 text-small leading-[1.45]">
            <p>
              <strong className="font-semibold">{name}</strong> <span className="text-muted">{what}</span>
            </p>
            {mode === "testnet" && id !== undefined ? (
              <a href={contractUrl(id)} target="_blank" rel="noopener noreferrer" aria-label={`${name} ${id}`} title={id} className={`code shrink-0 ${LINK}`}>
                {addressEnds(id)}
              </a>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Buttons({ now: { visit, sheet } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  return (
    <>
      <PlaceButton sheet={sheet} path="/send" testId="go-send" main lacks={visit.account.balances.ptsi < CENT ? copy.account.lacks.dollars : null}>
        <Glyph name="send" />
        {copy.money.send}
      </PlaceButton>
      <PlaceButton sheet={sheet} path="/receive" testId="go-receive">
        <Glyph name="receive" />
        {copy.money.receive}
      </PlaceButton>
    </>
  );
}

function Movements({ now: { sheet, operations, unread } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const t = copy.money;
  return (
    <section data-testid="operations" className="flex flex-col gap-3">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 className="text-lead font-semibold">{t.movements}</h2>
        {operations !== null && operations.items.length > LAST ? (
          <Link href="/movements" data-testid="operations-all" className="-mr-2 flex min-h-11 items-center gap-2 px-2 text-small font-medium hover:text-muted">
            {t.all}
            <Next />
          </Link>
        ) : null}
      </div>
      {operations === null ? (
        unread ? (
          <p className="text-body text-muted">{copy.account.noOperations}</p>
        ) : (
          <OperationsLoading />
        )
      ) : operations.items.length === 0 ? (
        <p className="border border-edge bg-surface p-4 text-small leading-[1.45] text-muted" data-testid="activity-empty">
          {copy.account.noneYet}
        </p>
      ) : (
        <OperationDays items={operations.items.slice(0, LAST)} now={operations.now} open={({ hash }, from) => sheet.show(`/receipt/${hash}`, from)} />
      )}
    </section>
  );
}
