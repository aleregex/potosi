"use client";

import { useEffect, useRef, useState } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import { askTooMuch, formatMoney, formatWhole, freeBonds, saveRefusal, tabStore, tooMuch } from "@/lib/potosi";
import { NETWORK_ACCOUNT } from "@/lib/potosi/accounts";
import { ActionButton } from "./action-button";
import { useFigures } from "./figures";
import { ButtonLink, Caps, Document, Lead, Line, Note, Screen, Title, Waiting } from "./parts";
import { TwoSignatures, useCovered } from "./progress";
import { TellAuthor } from "./tell-author";
import { useVisit } from "./use-statement";

/**
 * Screen 5, for the curious: nothing is owed and the bonds are back in the
 * wallet, with an invitation to ask for too much. While some are still kept it says that
 * instead, and offers to free them.
 */
export function FreeScreen() {
  const { copy, locale } = useCopy();
  const { bonds } = useFigures();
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
  const covered = useCovered();
  useEffect(() => {
    if (covered || kept || !released.current) return;
    released.current = false;
    if (document.activeElement === document.body) document.querySelector<HTMLElement>("[data-testid=ask-too-much]")?.focus({ preventScroll: true });
  }, [kept, covered]);

  if (visit === null) return <Waiting />;
  const t = copy.free;
  const { client, account, statement } = visit;
  const whole = (value: bigint) => `$${formatWhole(value, locale)}`;
  const asked = whole(tooMuch(statement.available));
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
        <span className="text-head">{formatMoney(statement.value, locale)}</span>
      </Line>
      <Line label={t.owed} testId="free-owed">
        <span className="text-head">{formatMoney(statement.owed, locale)}</span>
      </Line>
      {kept ? null : <p className="text-note text-positive">{t.note}</p>}
    </Document>
  );

  if (kept) {
    return (
      <Screen
        intro={<Title>{t.keptTitle}</Title>}
        actions={
          <ActionButton key="release" testId="release" doing={{ title: fill(copy.progress.doing.withdraw, { bonds: bonds(statement.kept) }), steps: ["network"] }} action={release}>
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
      intro={
        <>
          <Title>{t.title}</Title>
          <Lead testId="trap">
          {open ? fill(t.trap, { bonds: whole(statement.value), limit: whole(statement.limit), asked }) : copy.account.notNow.price}
          </Lead>
        </>
      }
      actions={
        <>
          <ActionButton key="ask" testId="ask-too-much" disabled={!open && !asking} doing={{ title: fill(copy.progress.doing.tooMuch, { asked }), steps: ["network"], signatures: 2 }} action={ask}>
            {fill(t.submit, { asked })}
          </ActionButton>
          {open ? <Note>{t.attempt}</Note> : null}
          <TwoSignatures count={open ? 2 : 0} />
          <ButtonLink href="/refused?skip" look="quiet" testId="skip">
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
