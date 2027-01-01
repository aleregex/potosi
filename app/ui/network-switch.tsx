"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useCopy } from "@/app/copy";
import { BUTTON, BUTTON_SHAPE } from "@/app/first/button-look";
import { Shell, SheetHead } from "@/app/first/shell";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { MAINNET_CAPS, agreeToMainnet, agreedToMainnet, chooseMainnet, formatWhole, leftOnMainnet, mainnetOn, resolveMode, subscribeNetwork, tellMainnetIsOff } from "@/lib/potosi";
import { repository } from "@/package.json";

const SIDE = "relative flex h-8 items-center px-2.5 text-note font-medium after:absolute after:-inset-y-1.5 after:inset-x-0";
const PLAIN = "inline-flex min-h-11 items-center text-small font-medium underline underline-offset-2 hover:text-positive";

/** Opens the warning in the switch that is on screen. */
let ask: (() => void) | null = null;

/** The way to mainnet from anywhere else in a page: the same as a press on the switch. */
export function goToMainnet(): void {
  if (mainnetOn() && agreedToMainnet()) chooseMainnet(true);
  else ask?.();
}

/**
 * The app's own network and mainnet, side by side in the line at the top of
 * every page. Going to mainnet for the first time says what is at stake; going
 * back never asks. Where mainnet is off its side is still there, and says so.
 */
export function NetworkSwitch() {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  const [open, setOpen] = useState(false);
  const real = mode === "mainnet";
  const on = mainnetOn();
  const t = copy.network;
  const home = copy.header.network[resolveMode()];
  const press = () => {
    if (!real) goToMainnet();
  };
  useEffect(() => {
    const mine = () => setOpen(true);
    ask = mine;
    return () => {
      if (ask === mine) ask = null;
    };
  }, []);
  const look = (here: boolean) => `${SIDE} ${here ? "bg-ink text-paper" : "bg-surface text-ink hover:bg-desk"}`;
  return (
    <>
      <div role="group" aria-label={t.label} data-testid="network-switch" data-network={mode} className="flex shrink-0 border-x border-edge">
        <button type="button" data-testid="network-home" aria-pressed={!real} onClick={() => real && chooseMainnet(false)} className={look(!real)}>
          {home}
        </button>
        <button type="button" data-testid="network-mainnet" aria-pressed={real} aria-haspopup={real ? undefined : "dialog"} title={on ? undefined : t.off} data-off={on ? undefined : true} onClick={press} className={`${look(real)} border-l border-edge ${on ? "" : "text-muted line-through"}`}>
          {copy.header.network.mainnet}
        </button>
      </div>
      <Shell open={open} turn={undefined} label={on ? t.ask.title : t.off} testId="network-sheet" onClose={() => setOpen(false)}>
        {!open ? null : on ? <Ask stay={() => setOpen(false)} /> : <Off close={() => setOpen(false)} />}
      </Shell>
    </>
  );
}

/** What is at stake, before the first time. */
function Ask({ stay }: { stay: () => void }) {
  const { copy, locale } = useCopy();
  const t = copy.network.ask;
  const caps = { account: formatWhole(MAINNET_CAPS.account, locale), total: formatWhole(MAINNET_CAPS.total, locale) };
  return (
    <div className="flex flex-col gap-6">
      <SheetHead>{t.title}</SheetHead>
      <ul data-testid="network-points" className="flex list-disc flex-col gap-2.5 pl-5 text-body leading-[1.45]">
        {t.points.map((point) => (
          <li key={point}>{fill(point, caps)}</li>
        ))}
      </ul>
      <p className="flex flex-wrap gap-x-6">
        <a href={`${repository}/blob/main/docs/mainnet.md`} target="_blank" rel="noopener noreferrer" className={PLAIN}>
          {t.run}
        </a>
        <a href={`${repository}/blob/main/docs/security.md`} target="_blank" rel="noopener noreferrer" className={PLAIN}>
          {t.security}
        </a>
      </p>
      <div className="flex flex-col gap-2.5">
        <button
          type="button"
          data-testid="network-go"
          className={`${BUTTON_SHAPE} ${BUTTON.primary}`}
          onClick={() => {
            agreeToMainnet();
            chooseMainnet(true);
          }}
        >
          {t.go}
        </button>
        <button type="button" data-testid="network-stay" className={`${BUTTON_SHAPE} ${BUTTON.outlined}`} onClick={stay}>
          {t.stay}
        </button>
      </div>
    </div>
  );
}

function Off({ close }: { close: () => void }) {
  const t = useCopy().copy.network;
  return (
    <div className="flex flex-col gap-6">
      <SheetHead>{t.off}</SheetHead>
      <p data-testid="network-off" className="text-pretty text-body leading-[1.45] text-muted">
        {t.offText}
      </p>
      <button type="button" className={`${BUTTON_SHAPE} ${BUTTON.outlined}`} onClick={close}>
        {t.understood}
      </button>
    </div>
  );
}

/** Once, for whoever was on mainnet when it was turned off. */
export function WasOff() {
  const t = useCopy().copy.network;
  const shown = useSyncExternalStore(subscribeNetwork, leftOnMainnet, () => false);
  if (!shown) return null;
  return (
    <div role="status" data-testid="network-was-off" className="flex flex-wrap items-center justify-center gap-x-4 border-b border-edge bg-surface px-5 py-1.5 text-small">
      <span>{t.wasOff}</span>
      <button type="button" data-testid="network-was-off-ok" onClick={tellMainnetIsOff} className={PLAIN}>
        {t.understood}
      </button>
    </div>
  );
}
