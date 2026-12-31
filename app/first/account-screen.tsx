"use client";

import Link from "next/link";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Glyph, Next } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";
import { addressEnds } from "@/lib/potosi";
import { useFigures } from "./figures";
import { missingOf } from "./missing";
import { OperationDays, OperationsLoading } from "./operations";
import { PlaceButton, PlaceFigure, PlaceScreen, type AtPlaceNow } from "./place-screen";

/** How many movements the place shows. The rest are in the full list. */
export const LAST = 5;

/** The third place: the dollars and where they are, sending and receiving them, and everything the account did. */
export function AccountScreen() {
  return (
    <PlaceScreen path="/account">
      {(now) => ({
        figure: <Held now={now} />,
        buttons: <Buttons now={now} />,
        after: <Movements now={now} />,
      })}
    </PlaceScreen>
  );
}

function Held({ now }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { money } = useFigures();
  const { wallet, passkey, pollar } = usePotosi();
  const { address, balances } = now.visit.account;
  const t = copy.money;
  // What holds the account, by the way the person came in.
  const name = pollar?.active === "wallet" ? pollar.walletName : wallet?.active ? wallet.name : null;
  const own = pollar?.active === "wallet" || wallet?.active === true;
  const where = own ? (name === null ? t.where.wallet : fill(t.where.named, { name })) : pollar?.active || passkey?.active ? t.where.potosi : t.where.browser;
  const about = (
    <>
      <p>
        {t.about} <strong className="font-semibold">{t.ticker}</strong>.
      </p>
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

function Buttons({ now: { visit, sheet } }: { now: AtPlaceNow }) {
  const { copy } = useCopy();
  const { get } = missingOf(visit);
  const { lacks } = copy.account;
  return (
    <>
      <PlaceButton sheet={sheet} path="/send" testId="go-send" main lacks={get === null ? null : get === "deposit" ? lacks.bonds : lacks.later}>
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
