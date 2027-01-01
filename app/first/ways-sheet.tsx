"use client";

import { LocalMoney } from "@/app/cash/local-money";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Glyph } from "@/app/ui/icons";
import { goToMainnet } from "@/app/ui/network-switch";
import { fill } from "@/lib/i18n";
import { capabilitiesOf, mainnetOn } from "@/lib/potosi";
import { BUTTON, BUTTON_SHAPE } from "./button-look";
import { CENT, useFigures } from "./figures";
import { Choice } from "./how-sheet";
import { ButtonLink, Lead, Screen, Title } from "./parts";
import { useGo } from "./sheet";

export type Way = "receive" | "send";
const SIDE = { receive: "buy", send: "sell" } as const;

/** The first question of Receive and of Send: with an address of Stellar, or in bolivianos with a bank. The second is real money, so off mainnet it is there and cannot be pressed. */
export function WaysSheet({ action }: { action: Way }) {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const t = copy.cash.ways;
  const real = mode === "mainnet";
  return (
    <Screen
      intro={<Title>{copy[action].title}</Title>}
      actions={
        <>
          <div className="divide-y divide-line border border-edge">
            <ButtonLink href={`/${action}/address`} look="row" testId={`${action}-address-way`}>
              <Choice icon={action} name={t[action].crypto.name} hint={t[action].crypto.hint} />
            </ButtonLink>
            {real ? (
              <ButtonLink href={`/${action}/local`} look="row" testId={`${action}-local-way`}>
                <Choice icon="dollars" name={t[action].local.name} hint={t[action].local.hint} />
              </ButtonLink>
            ) : (
              <button type="button" aria-disabled="true" data-testid={`${action}-local-way`} className={`${BUTTON_SHAPE} ${BUTTON.row} cursor-default !text-muted hover:!bg-surface`}>
                <Glyph name="dollars" />
                <span className="min-w-0 flex-1 leading-[1.3]">
                  {t[action].local.name}
                  <span className="block text-note font-normal">{t.only}</span>
                </span>
              </button>
            )}
          </div>
          {action === "send" && capabilitiesOf(mode).ptsiExchange ? (
            <div className="border border-edge">
              <ButtonLink href="/convert" look="row" testId="send-convert-way">
                <Choice icon="get" name={copy.exchange.to_usdc.title} hint={copy.exchange.way} />
              </ButtonLink>
            </div>
          ) : null}
          {!real && mainnetOn() ? (
            <button type="button" data-testid="ways-go-mainnet" onClick={goToMainnet} className={`${BUTTON_SHAPE} ${BUTTON.plain}`}>
              {t.go}
            </button>
          ) : null}
        </>
      }
    />
  );
}

/** Bolivianos, in or out, in a sheet of the home. */
export function LocalSheet({ action }: { action: Way }) {
  const { copy } = useCopy();
  const go = useGo();
  const t = copy.cash;
  return (
    <div className="flex flex-col gap-6">
      <Title onBack={() => go(`/${action}`)}>{t.ways[action].local.name}</Title>
      <Lead>{t.ways[action].local.hint}</Lead>
      {action === "send" ? <BankTakesUsdc /> : null}
      <LocalMoney only={SIDE[action]} />
    </div>
  );
}

/** A bank is paid from USDC: whoever holds dollars of Potosí is told the step that is missing, over the window of Pollar. */
function BankTakesUsdc() {
  const { copy } = useCopy();
  const { mode, snapshot } = usePotosi();
  const { money } = useFigures();
  const ptsi = snapshot?.account?.balances.ptsi ?? 0n;
  if (!capabilitiesOf(mode).ptsiExchange || ptsi < CENT) return null;
  const t = copy.exchange.bank;
  return (
    <div data-testid="bank-takes-usdc" className="flex flex-col gap-3 border border-edge bg-surface p-3">
      <p className="text-small leading-[1.45]">{fill(t.text, { amount: money(ptsi) })}</p>
      <ButtonLink href="/convert" look="primary" testId="bank-convert">
        {copy.exchange.to_usdc.title}
      </ButtonLink>
    </div>
  );
}
