"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { MAINNET, explorerLinks } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { useFigures } from "./figures";
import { Lead, Screen, Title, Waiting } from "./parts";
import { useVisit } from "./use-statement";
import { fill } from "@/lib/i18n";

const LINK = "inline-flex min-h-11 w-fit items-center text-small underline underline-offset-2 hover:text-positive";

/**
 * On mainnet, in the place of the desk: nobody sells bonds here, so this says
 * where they are bought, what their issuer asks, and lets the account receive
 * them, which a classic asset needs to be told once.
 */
export function GetUstry() {
  const { copy } = useCopy();
  const { settle } = usePotosi();
  const visit = useVisit();
  if (visit === null) return <Waiting />;
  const { client, account } = visit;
  const t = copy.network.bond;
  const trusts = account.standing?.trustsBond === true;
  return (
    <Screen
      intro={
        <>
          <Title>{t.title}</Title>
          <Lead testId="buy-elsewhere">{t.text}</Lead>
        </>
      }
      actions={
        trusts ? undefined : (
          <>
            <ActionButton
              testId="trust-bond"
              doing={{ title: t.doing, steps: ["network"] }}
              action={async () => {
                await client.trustBond();
                await settle();
              }}
            >
              {t.trust}
            </ActionButton>
            <p className="text-small leading-[1.45] text-muted">{t.trustNote}</p>
          </>
        )
      }
    >
      <div className="flex flex-col gap-3">
        <p data-testid="bond-terms" className="border border-danger p-3 text-small leading-[1.45]">
          {t.rules}
        </p>
        {trusts ? (
          <p data-testid="bond-trusted" className="text-small text-muted">
            {t.trusted}
          </p>
        ) : null}
        <p data-testid="bond-address" className="code select-text break-all border border-edge bg-field p-3 text-body leading-[1.5]">
          {account.address}
        </p>
        <a href={explorerLinks(MAINNET.explorer).asset(MAINNET.deployment.classicBond!)} target="_blank" rel="noopener noreferrer" data-testid="bond-explorer" className={LINK}>
          {t.see}
        </a>
      </div>
    </Screen>
  );
}

/** The two caps of the vault and what is used of each, where they are small enough to meet. */
export function CapLines() {
  const { copy } = useCopy();
  const { count } = useFigures();
  const standing = useVisit()?.account.standing;
  if (!standing) return null;
  const t = copy.network.caps;
  const line = (text: string, { used, cap }: { used: bigint; cap: bigint }) => fill(text, { used: count(used), cap: count(cap) });
  return (
    <div data-testid="caps" className="flex flex-col gap-1 text-small leading-[1.4] text-muted">
      <p data-testid="cap-account">{line(t.mine, standing.account)}</p>
      <p data-testid="cap-total">{line(t.all, standing.total)}</p>
    </div>
  );
}
