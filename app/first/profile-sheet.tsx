"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Leave } from "@/app/ui/frame";
import { Glyph } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";
import { addressEnds, explorerLinks, networkOf } from "@/lib/potosi";
import { BUTTON, BUTTON_SHAPE } from "./action-button";
import { Rows, Screen, Title } from "./parts";
import { useCopied } from "./use-copied";

/** The account itself: its whole address, what holds it, the three tokens it uses, and the way out of it. */
export function ProfileSheet() {
  const { copy } = useCopy();
  const { account } = usePotosi();
  if (account === null) return null;
  return (
    <Screen intro={<Title>{copy.settings.profile}</Title>}>
      <Address address={account} />
      <Tokens />
      <div className="border border-edge">
        <Leave row />
      </div>
    </Screen>
  );
}

function Address({ address }: { address: string }) {
  const { copy } = useCopy();
  const { wallet, passkey, pollar } = usePotosi();
  const { state, copyIt, whole } = useCopied<HTMLParagraphElement>(address);
  const t = copy.money;
  // What holds the account, by the way the person came in.
  const name = pollar?.active === "wallet" ? pollar.walletName : wallet?.active ? wallet.name : null;
  const own = pollar?.active === "wallet" || wallet?.active === true;
  const where = own ? (name === null ? t.where.wallet : fill(t.where.named, { name })) : pollar?.active || passkey?.active ? t.where.potosi : t.where.browser;
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-small font-semibold text-muted">{t.address}</h3>
      <p ref={whole} data-testid="profile-address" className="code select-text break-all border border-edge bg-field p-3 text-body leading-[1.5]">
        {address}
      </p>
      <button type="button" data-testid="profile-copy" onClick={() => void copyIt()} className={`${BUTTON_SHAPE} ${BUTTON.outlined}`}>
        <Glyph name={state === "copied" ? "check" : "copy"} />
        <span aria-live="polite">{state === "copied" ? copy.receive.copied : copy.receive.copy}</span>
      </button>
      {state === "byHand" ? (
        <p role="status" className="text-small text-muted">
          {copy.receive.byHand}
        </p>
      ) : null}
      <p className="text-small leading-[1.45] text-muted" data-testid="held-where">
        <Glyph name="wallet" className="mr-2 inline size-4 align-[-3px]" />
        {where}
      </p>
      {pollar?.active ? (
        <p data-testid="account-custody" className="text-small leading-[1.45] text-muted">
          {t.through} {t.custody[pollar.active]}
        </p>
      ) : null}
    </section>
  );
}

const LINK = "inline-flex min-h-11 w-fit items-center underline underline-offset-2 hover:text-positive";

/** The contract of the dollars, whole, to copy or to look up. */
function Contract({ id, url }: { id: string; url: string }) {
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
      <a href={url} target="_blank" rel="noopener noreferrer" data-testid="ptsi-explorer" className={LINK}>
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
  const { deployment, explorer } = networkOf(mode);
  const { ptsi, bond, desk } = deployment;
  const { contract: contractUrl } = explorerLinks(explorer);
  const real = mode !== "mock";
  const tokens = [
    { key: "ptsi", name: t.ticker, what: t.dollars, id: ptsi },
    { key: "tbond", name: t.bondName, what: t.bond, id: bond },
    // Nothing here is paid with USDC on mainnet.
    ...(mode === "mainnet" ? [] : [{ key: "tusdc", name: t.usdcName, what: t.usdc, id: desk?.usdc }]),
  ];
  return (
    <section data-testid="tokens" className="flex flex-col gap-2 text-small leading-[1.45]">
      {mode === "mainnet" ? null : <h3 className="text-small font-semibold text-muted">{t.tokensTitle}</h3>}
      <Rows as="ul">
        {tokens.map(({ key, name, what, id }) => (
          <li key={key} data-testid={`token-${key}`} className="flex min-h-11 items-center justify-between gap-3 !py-1 text-small leading-[1.45]">
            <p>
              <strong className="font-semibold">{name}</strong> <span className="text-muted">{what}</span>
            </p>
            {real && id !== undefined ? (
              <a href={contractUrl(id)} target="_blank" rel="noopener noreferrer" aria-label={`${name} ${id}`} title={id} className={`code shrink-0 ${LINK}`}>
                {addressEnds(id)}
              </a>
            ) : null}
          </li>
        ))}
      </Rows>
      <p data-testid="tokens-about" className="pt-2 text-muted">
        {t.about} <strong className="font-semibold">{t.ticker}</strong>. {real ? t.aboutContract : t.aboutSimulated}
      </p>
      {real ? <Contract id={ptsi} url={contractUrl(ptsi)} /> : null}
    </section>
  );
}
