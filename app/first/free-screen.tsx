"use client";

import { useEffect, useRef, useState } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { askTooMuch, formatMoney, formatWhole, freeBonds, saveRefusal, tabStore, tooMuch } from "@/lib/potosi";
import { NETWORK_ACCOUNT } from "@/lib/potosi/accounts";
import { ActionButton } from "./action-button";
import { ButtonLink, Caps, Document, Line, Note, Screen, Title, Waiting } from "./parts";
import { TellAuthor } from "./tell-author";
import { useVisit } from "./use-statement";

/**
 * Screen 5: nothing is owed and the bonds are back in the wallet, with an
 * invitation to ask for too much. While some are still kept it says that
 * instead, and offers to free them.
 */
export function FreeScreen() {
  const { copy, locale } = useCopy();
  const { mode, settle } = usePotosi();
  const operations = useFollowing(async (reader, address) => (address === null ? null : reader.activityOf(address))).data;
  // The request puts the bonds in for a moment. The screen does not change under it.
  const [asking, setAsking] = useState(false);
  // Receiving test bonds is where everybody starts, not something to be done with.
  const nothingDone = operations?.items.every(({ kind }) => kind === "faucet");
  const visit = useVisit(({ statement }) =>
    statement.owed > 0n || statement.bonds === 0n || (statement.kept === 0n && nothingDone) ? "/account" : null,
  );
  const kept = visit !== null && visit.statement.kept > 0n && !asking;

  // The button that freed the bonds is gone with them: the keyboard goes on from the one in its place.
  const released = useRef(false);
  useEffect(() => {
    if (kept || !released.current) return;
    released.current = false;
    if (document.activeElement === document.body) document.querySelector<HTMLElement>("[data-testid=ask-too-much]")?.focus({ preventScroll: true });
  }, [kept]);

  if (visit === null) return <Waiting place="withdraw" />;
  const t = copy.free;
  const { client, account, statement } = visit;
  const asked = formatWhole(tooMuch(statement.available), locale);
  const open = statement.available > 0n;
  // Only an account the test network knows: a simulated one is a label that nobody can check.
  const real = mode === "testnet" && NETWORK_ACCOUNT.test(account.address);

  async function ask(): Promise<string> {
    setAsking(true);
    try {
      saveRefusal(tabStore(), account.address, await askTooMuch(client, account.address));
      return "/refused";
    } finally {
      await settle();
      // The next screen is on its way: only a visit that stays here looks again.
      setTimeout(() => setAsking(false), 1_000);
    }
  }

  async function release(): Promise<void> {
    released.current = true;
    try {
      await freeBonds(client, account.address);
    } catch (error) {
      released.current = false;
      throw error;
    }
    await settle();
  }

  const sheet = (
    <Document>
      <Caps as="h2">{t.account}</Caps>
      <Line label={t.bonds} testId="free-bonds">
        <span className="text-[20px]">{formatMoney(statement.value, locale)}</span>
      </Line>
      <Line label={t.owed} testId="free-owed">
        <span className="text-[20px]">{formatMoney(statement.owed, locale)}</span>
      </Line>
      {kept ? null : <p className="text-[13px] text-positive">{t.note}</p>}
    </Document>
  );

  if (kept) {
    return (
      <Screen
        place="withdraw"
        intro={<Title>{t.keptTitle}</Title>}
        actions={
          <ActionButton key="release" testId="release" action={release}>
            {t.release}
          </ActionButton>
        }
      >
        {sheet}
      </Screen>
    );
  }

  return (
    <Screen
      place="withdraw"
      intro={<Title>{t.title}</Title>}
      outro={
        <section className="mt-2 flex flex-col gap-2.5 border-t border-ink pt-4 lg:mt-0">
          <h2 className="text-wrap font-serif text-[22px] font-semibold leading-[1.2] lg:text-balance lg:text-[clamp(24px,1.5vw,28px)]">{t.trapTitle}</h2>
          <p className="text-[16px] leading-[1.45] text-muted lg:text-[clamp(16px,0.9vw,18px)]" data-testid="trap">
            {open
              ? fill(t.trap, { bonds: formatWhole(statement.value, locale), limit: formatWhole(statement.limit, locale), asked })
              : copy.account.notNow.price}
          </p>
        </section>
      }
      actions={
        <>
          <ActionButton key="ask" testId="ask-too-much" disabled={!open && !asking} action={ask}>
            {fill(t.submit, { asked })}
          </ActionButton>
          {open ? <Note>{t.attempt}</Note> : null}
          <ButtonLink href="/refused?skip" look="link" testId="skip">
            {t.skip}
          </ButtonLink>
        </>
      }
      more={real ? <TellAuthor account={account.address} /> : undefined}
    >
      {sheet}
    </Screen>
  );
}
