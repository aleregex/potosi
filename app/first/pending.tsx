"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Cross, Striking } from "@/app/ui/icons";
import { useCameFrom } from "@/app/ui/places";
import { fill } from "@/lib/i18n";
import { EXCHANGES, isExchange, landed, receiptOf, type Pending } from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { useFigures } from "./figures";
import { ButtonLink, Screen, Title } from "./parts";
import { useGo } from "./sheet";
import { StatusLine } from "./status-line";
import { LOOK_EVERY_MS, useForget, useKeepMemo, usePending, usePendingLife } from "./use-send";
import type { Visit } from "./use-statement";

/** Looks for the operation until it is found or can no longer happen. `found` gets the address of its receipt. */
function useWatch(pending: Pending | null, { client }: Visit, found: (receipt: string) => void): "waiting" | "gone" {
  const { settle } = usePotosi();
  const keep = useKeepMemo();
  const life = usePendingLife();
  const [goneAt, setGoneAt] = useState<number | null>(null);
  const latest = useRef({ client, found, keep, settle });
  useEffect(() => {
    latest.current = { client, found, keep, settle };
  });

  useEffect(() => {
    if (pending === null) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const look = async () => {
      const late = Date.now() - pending.sentAt > life;
      try {
        if (await landed(latest.current.client, pending)) {
          await latest.current.settle();
          await latest.current.keep(latest.current.client, pending);
          const receipt = await receiptOf(latest.current.client, pending);
          if (!stopped) latest.current.found(receipt);
          return;
        }
        if (late && !stopped) return setGoneAt(pending.sentAt);
      } catch {
        // The network did not answer: that says nothing about the operation.
      }
      if (!stopped) timer = setTimeout(() => void look(), LOOK_EVERY_MS);
    };
    void look();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [pending, life]);

  return pending !== null && goneAt === pending.sentAt ? "gone" : "waiting";
}

const GIVEN = { USDC: "usdc", BOND: "bonds", PTSI: "dollars" } as const;

/** What the operation was, in the words of its own button. */
function useName(): (pending: Pending) => string {
  const { copy } = useCopy();
  const { typed } = useFigures();
  return ({ kind, amount }) => {
    if (isExchange(kind)) return fill(copy.exchange[kind].submit, { amount: typed[GIVEN[EXCHANGES[kind].gives]](amount) });
    if (kind === "deposit" || kind === "withdraw") return fill(copy.move[kind].submit, { bonds: typed.bonds(amount) });
    if (kind === "sell") return fill(copy.sell.submit, { bonds: typed.bonds(amount) });
    if (kind === "send") return fill(copy.send.submit, { amount: typed.dollars(amount) });
    if (kind === "exit") return fill(copy.exit.submit, { amount: typed.dollars(amount) });
    if (kind === "buy") return fill(copy.buy.submit, { usdc: typed.usdc(amount) });
    return fill(kind === "mint" ? copy.get.submit : copy.giveBack.submit, { amount: typed.dollars(amount) });
  };
}

/**
 * In front of a form: while an operation sent before a reload is on its way,
 * that is what the screen says. Its receipt follows, or with `stay`, for bonds,
 * the same screen again, which goes on from there.
 */
export function PendingGate({ visit, stay = false, children }: { visit: Visit; stay?: boolean; children: ReactNode }) {
  const pending = usePending(visit.account.address);
  return pending === null ? children : <OnItsWay pending={pending} visit={visit} stay={stay} />;
}

function OnItsWay({ pending, visit, stay }: { pending: Pending; visit: Visit; stay: boolean }) {
  const { copy } = useCopy();
  const go = useGo();
  const room = useCameFrom();
  const forget = useForget();
  const name = useName();
  const t = copy.pending;
  const state = useWatch(pending, visit, (receipt) => {
    if (!stay || pending.kind !== "deposit") go(receipt, true);
    forget();
  });
  const operation = name(pending);
  return (
    <Screen
      back="room"
      intro={
        <div role="status" className="flex flex-col gap-3" data-testid="pending" data-state={state}>
          {state === "gone" ? null : <Striking />}
          <Title>{state === "gone" ? t.goneTitle : t.title}</Title>
          <p className="text-body leading-[1.45] text-muted">{fill(state === "gone" ? t.gone : t.text, { operation })}</p>
        </div>
      }
      actions={
        state === "gone" ? (
          <ActionButton testId="pending-again" action={async () => forget()}>
            {t.again}
          </ActionButton>
        ) : (
          <ButtonLink href={room} look="outlined">
            {copy.header.back}
          </ButtonLink>
        )
      }
    />
  );
}

/** Where each kind of operation is sent from: its screen says how it goes while nobody knows. */
const PATH: Record<Pending["kind"], string> = { deposit: "/deposit", withdraw: "/withdraw", mint: "/get", repay: "/give-back", buy: "/buy", sell: "/sell", exit: "/exit", send: "/send/address", buy_bond: "/buy", sell_bond: "/sell", to_usdc: "/convert", to_ptsi: "/convert" };

/** The same in one thin line, on the account. A press opens it. Once it is found the figures say it. */
export function PendingLine({ visit, open }: { visit: Visit; open: (path: string, from: HTMLElement) => void }) {
  const { copy } = useCopy();
  const pending = usePending(visit.account.address);
  const forget = useForget();
  const name = useName();
  const state = useWatch(pending, visit, forget);
  const t = copy.pending;
  if (pending === null) return null;
  return (
    <div className="flex min-w-0 items-center">
      <StatusLine testId="pending-line" data-state={state} still={state === "gone"} onPress={(from) => open(PATH[pending.kind], from)}>
        {fill(state === "gone" ? t.lineGone : t.line, { operation: name(pending) })}{" "}
      </StatusLine>
      {state === "gone" ? (
        <button type="button" aria-label={t.dismiss} onClick={forget} className="grid size-11 shrink-0 place-items-center hover:bg-surface">
          <Cross />
        </button>
      ) : null}
    </div>
  );
}
