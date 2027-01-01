"use client";

import {
  describeRampAction,
  rampCanRequote,
  rampCountdown,
  rampFailureNeedsSupport,
  rampFailureReason,
  rampLegNote,
  rampLegTimeLeft,
  rampOrderReceive,
  rampOrderRequirement,
  rampOrderResolutionText,
  rampOrderStopped,
  rampPaymentTimeLeft,
  serverNow,
  type RampOrder,
} from "@pollar/core";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { BUTTON, BUTTON_OFF, BUTTON_SHAPE } from "@/app/first/button-look";
import { Main, NetworkLink, SheetFoot } from "@/app/first/parts";
import { Outcome } from "@/app/first/shell";
import { useCopied } from "@/app/first/use-copied";
import { Glyph, Working } from "@/app/ui/icons";
import { Notice, Row } from "@/app/ui/primitives";
import { isOpen, legFacts, localAmount, orderEnds } from "@/lib/cash";
import { fill } from "@/lib/i18n";
import { Head, type Side } from "./head";
import { Hash } from "./orders";
import { NotSigned, approve, canCancel, problemOf, sign, signaturesOf, stagesOf, type PollarTask, type Ramps, type Stage } from "./ramp";
import { savePicture, sourceOf } from "./save-image";

/** Pollar looks for a payment at most once in ten seconds. After "I have paid" it is asked that often, for two minutes. */
const CHECK_EVERY_MS = 10_000;
const CHECKS = 12;

/** Follows an order as Pollar says to, until it ends or stops. Reading it never signs or pays anything. */
function useOrder(client: Ramps, id: string, first: RampOrder | null) {
  const [order, setOrder] = useState(first);
  const [trouble, setTrouble] = useState(false);
  const [turn, setTurn] = useState(0);
  const again = useCallback(() => setTurn((now) => now + 1), []);
  const take = useCallback((next: RampOrder) => {
    setOrder(next);
    setTrouble(false);
  }, []);
  useEffect(() => {
    const stop = new AbortController();
    const lost = () => {
      if (!stop.signal.aborted) setTrouble(true);
    };
    client.pollRampOrder(id, { signal: stop.signal, onUpdate: take, onError: lost }).catch(lost);
    return () => stop.abort();
  }, [client, id, turn, take]);
  return { order, trouble, take, again };
}

/** Asks about a payment: when the visitor says it was made, and when they come back to the page, which is usually right after. */
function usePaymentCheck(client: Ramps, id: string, waiting: boolean, { take, again }: Pick<ReturnType<typeof useOrder>, "take" | "again">) {
  const [asked, setAsked] = useState(false);
  const last = useRef(0);
  useEffect(() => {
    if (!waiting) return;
    let over = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async (left: number) => {
      last.current = Date.now();
      // No answer says nothing about the payment: the next look asks again.
      const found = await client.checkRampOrder(id).catch(() => null);
      if (over) return;
      if (found !== null) {
        take(found);
        if (found.pendingAction?.kind !== "FIAT_PAYMENT") return again();
      }
      if (left > 1) timer = setTimeout(() => void look(left - 1), CHECK_EVERY_MS);
      else setAsked(false);
    };
    const back = () => {
      if (!document.hidden && !asked && Date.now() - last.current >= CHECK_EVERY_MS) void look(1);
    };
    if (asked) void look(CHECKS);
    document.addEventListener("visibilitychange", back);
    return () => {
      over = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, [client, id, waiting, asked, take, again]);
  return { checking: asked && waiting, check: () => setAsked(true) };
}

/** The time at Pollar's clock, second by second while something runs out. */
function useClock(runs: boolean): number {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    if (!runs) return;
    const timer = setInterval(() => setNow(serverNow()), 1_000);
    return () => clearInterval(timer);
  }, [runs]);
  return now;
}

interface Followed {
  client: Ramps;
  id: string;
  first: RampOrder | null;
  side: Side;
  /** Something moved: the balance and the lists are old. */
  onMoved: () => void;
  /** Back to a new one. With `order`, for the same amount. */
  onNew: (order?: RampOrder) => void;
  /** Opens a window of Pollar's over this, and calls back when it closes. */
  hand: (task: PollarTask, then: (finished: boolean) => void) => void;
}

/** An order from its first step to what arrived. It can be left and opened again at any time. */
export function OrderProgress({ client, id, first, side, onMoved, onNew, hand }: Followed) {
  const { copy, locale } = useCopy();
  const t = copy.cash.flow;
  const following = useOrder(client, id, first);
  const { order, trouble } = following;
  const moment = order === null ? null : [order.state, ...order.legs.map(({ status }) => status)].join();
  const moved = useRef({ moment, onMoved });
  useEffect(() => {
    const before = moved.current.moment;
    moved.current = { moment, onMoved };
    if (before !== null && before !== moment) onMoved();
  }, [moment, onMoved]);

  if (order === null) {
    return (
      <>
        <Head side={side} title={t.title[side === "buy" ? "ONRAMP" : "OFFRAMP"]} onBack={() => onNew()} />
        <p role="status" className="text-small text-muted">{trouble ? t.order.trouble : t.order.reading}</p>
      </>
    );
  }
  const stages = stagesOf(order, t, locale);
  const ends = orderEnds(order, locale);
  const done = order.state === "completed";
  return (
    <div data-testid="order-progress" data-state={order.state} className="flex min-w-0 flex-col gap-5">
      <Head side={side} title={t.title[order.direction]} onBack={() => onNew()} />
      {done ? <Done order={order} /> : (
        <>
          {ends === null ? null : <p data-testid="order-ends" className="numeric text-center text-lead font-semibold">{ends.paid} → {ends.received}</p>}
          <Now {...{ client, order, stages, following, hand, onNew }} />
        </>
      )}
      <Stages stages={stages} />
      {trouble && !done ? <p role="status" className="text-note text-muted">{t.order.trouble}</p> : null}
      <Hashes order={order} />
      <p className="break-all text-note text-muted">{fill(t.order.number, { id: order.id })}</p>
      {isOpen(order) ? <Cancel client={client} order={order} take={following.take} /> : (
        <SheetFoot>
          <button type="button" data-testid="order-another" onClick={() => onNew()} className={`${BUTTON_SHAPE} ${BUTTON.primary}`}>{t.order.another}</button>
        </SheetFoot>
      )}
    </div>
  );
}

const TONE: Record<Stage["state"], string> = { done: "border-positive text-positive", now: "border-primary bg-primary text-on-primary", next: "border-line text-muted", failed: "border-danger text-danger" };

function Stages({ stages }: { stages: Stage[] }) {
  const t = useCopy().copy.cash.flow.stages;
  return (
    <ol data-testid="order-stages" className="flex flex-col border border-line">
      {stages.map(({ key, title, state }, index) => (
        <li key={key} data-state={state} aria-current={state === "now" ? "step" : undefined} className="flex min-w-0 items-center gap-3 border-b border-line px-3 py-2.5 last:border-b-0">
          <span aria-hidden="true" className={`numeric grid size-6 shrink-0 place-items-center border text-note font-medium ${TONE[state]}`}>
            {state === "done" ? <Glyph name="check" className="size-3.5" /> : index + 1}
          </span>
          <span className={`min-w-0 flex-1 break-words text-small leading-[1.35] ${state === "now" ? "font-semibold" : state === "next" ? "text-muted" : ""}`}>{title}</span>
          <span className={`shrink-0 text-note ${state === "failed" ? "text-danger" : "text-muted"}`}>{t.state[state]}</span>
        </li>
      ))}
    </ol>
  );
}

function Hashes({ order }: { order: RampOrder }) {
  const t = useCopy().copy.cash.flow.order;
  const hashes = order.legs.flatMap((leg) => legFacts(leg).hashes);
  if (hashes.length === 0) return null;
  return (
    <section className="flex flex-col gap-1">
      <h4 className="text-small font-medium">{t.hashes}</h4>
      <ul data-testid="order-hashes" className="flex flex-col">
        {hashes.map((one) => <li key={one.hash}><Hash {...one} /></li>)}
      </ul>
    </section>
  );
}

function Done({ order }: { order: RampOrder }) {
  const { copy, locale } = useCopy();
  const t = copy.cash.flow.order;
  const got = rampOrderReceive(order);
  const note = order.legs.map((leg) => rampLegNote(leg, locale)).find((one) => one !== null) ?? null;
  return (
    <div role="status" data-testid="order-done" className="flex flex-col gap-3">
      <Outcome mark="done">
        {got === null ? null : <Main label={t.done[order.direction]} testId="order-received">{`${localAmount(got.amount, locale)} ${got.unit}`}</Main>}
      </Outcome>
      <p className="text-small leading-[1.45] text-muted">{t.doneNote[order.direction]}</p>
      {note === null ? null : <p className="text-small leading-[1.45] text-muted">{note}</p>}
    </div>
  );
}

const PRIMARY = `${BUTTON_SHAPE} ${BUTTON.primary}`;
const QUIET = `${BUTTON_SHAPE} ${BUTTON.quiet}`;

interface Acting extends Pick<Followed, "client" | "onNew" | "hand"> {
  order: RampOrder;
  stages: Stage[];
  following: ReturnType<typeof useOrder>;
}

/** What the order waits for now: the payment, a signature, something of Pollar's, or nothing but time. */
function Now({ client, order, stages, following, hand, onNew }: Acting) {
  const { copy, locale } = useCopy();
  const t = copy.cash.flow;
  const { take, again } = following;
  const [busy, setBusy] = useState<"sign" | "approve" | "retry" | null>(null);
  const [problem, setProblem] = useState<{ text: string; about: string | null } | null>(null);
  const view = describeRampAction(order, locale);
  const { action } = view;
  const about = action?.actionId ?? null;
  const payment = usePaymentCheck(client, order.id, action?.kind === "FIAT_PAYMENT", following);
  const stage = stages.find(({ state }) => state === "now" || state === "failed");
  const count = signaturesOf(stages);
  const request = action?.kind === "COSIGN_APPROVAL" ? action.cosignRequestId : null;

  // A provider's sign-in moves nothing, and where Pollar's settings say so it is approved without asking.
  useEffect(() => {
    if (request === null) return;
    let over = false;
    void (async () => {
      const passed = await client.autoApproveSignIn(await client.cosign.get(request));
      if (passed && !over) again();
    })().catch(() => {});
    return () => {
      over = true;
    };
  }, [client, request, again]);

  async function run(what: "sign" | "approve" | "retry", work: () => Promise<void>) {
    if (busy !== null) return;
    setBusy(what);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem({ text: error instanceof NotSigned ? t.errors.notSigned : problemOf(error, t, locale), about });
      // What it waits for may have changed meanwhile.
      await client.getRampOrder(order.id).then(take, () => {});
    } finally {
      setBusy(null);
    }
  }
  const inWindow = () => hand({ kind: "approve" }, again);
  const wrong = problem !== null && problem.about === about ? <p role="alert" data-testid="order-problem" className="text-small leading-[1.4] text-danger">{problem.text}</p> : null;

  if (order.failure !== null && (action === null || action.kind === "NONE")) return <Stopped {...{ client, order, hand, onNew, again, wrong }} retrying={busy === "retry"} retry={() => run("retry", async () => { take(await client.retryRampOrder(order.id)); again(); })} />;
  if (!isOpen(order)) return <p role="alert" className="text-small text-danger">{order.state === "refunded" ? t.order.refunded : t.order.stopped}</p>;

  if (action?.kind === "FIAT_PAYMENT") return <Payment view={view} order={order} {...payment} />;
  if (action?.kind === "SIGNATURE" || action?.kind === "COSIGN_APPROVAL") {
    const signs = action.kind === "SIGNATURE";
    const working = busy === "sign" || busy === "approve";
    const press = () =>
      run(signs ? "sign" : "approve", async () => {
        if (signs) take(await sign(client, order.id, action.actionId));
        else if (!(await approve(client, action.cosignRequestId))) inWindow();
        again();
      });
    const waits = signs && !view.canSign;
    return (
      <section data-testid="order-sign" className="flex flex-col gap-3 border border-edge p-3">
        {count.total > 1 ? <p data-testid="order-signature" className="text-note text-muted">{fill(t.order.total, count)}</p> : null}
        <p className="break-words text-body font-semibold">{stage?.title ?? view.title}</p>
        <p className="text-small leading-[1.45] text-muted">{count.total > 1 ? fill(t.order.signs, count) : t.order.signsOne}</p>
        {wrong}
        <button type="button" data-testid="order-authorize" disabled={working || waits} aria-busy={working || undefined} onClick={press} className={`${PRIMARY} ${working || waits ? BUTTON_OFF : ""}`}>
          {working ? (signs ? t.order.signing : t.order.approving) : waits ? t.order.preparing : signs ? t.order.sign : t.order.approve}
        </button>
        {!signs && wrong !== null ? <button type="button" onClick={inWindow} className={QUIET}>{t.steps.approve}</button> : null}
      </section>
    );
  }
  if (action?.kind === "KYC") {
    return (
      <section data-testid="order-verify" className="flex flex-col gap-3 border border-edge p-3">
        <p className="text-body font-semibold">{view.title}</p>
        {view.note === null ? null : <p className="text-small leading-[1.45] text-muted">{view.note}</p>}
        {view.link === null ? null : <a href={view.link} target="_blank" rel="noopener noreferrer" className={PRIMARY}>{view.linkLabel ?? t.order.open}</a>}
      </section>
    );
  }
  return <Waits order={order} stage={stage} />;
}

/** Nothing to do but wait, and nothing lost by leaving. */
function Waits({ order, stage }: { order: RampOrder; stage: Stage | undefined }) {
  const { copy, locale } = useCopy();
  const t = copy.cash.flow.order;
  const now = useClock(stage !== undefined);
  const left = stage === undefined ? null : rampLegTimeLeft(stage.leg, now);
  const note = stage === undefined ? null : rampLegNote(stage.leg, locale);
  return (
    <section role="status" data-testid="order-waits" className="flex flex-col gap-2 border border-line p-3">
      <p className="flex items-center gap-2.5 text-body font-semibold">
        <Working />
        {stage?.acts ? t.preparing : t.waiting[order.direction]}
      </p>
      {left === null || left === 0 ? null : <p aria-hidden="true" className="numeric text-small text-muted">{fill(t.soon, { time: rampCountdown(left) })}</p>}
      {note === null ? null : <p className="text-small text-muted">{note}</p>}
      <p className="text-small leading-[1.45] text-muted">{t.leave}</p>
    </section>
  );
}

/** What to pay with: nearly always a QR, and else the details or the page that Pollar gives. */
function Payment({ view, order, checking, check }: { view: ReturnType<typeof describeRampAction>; order: RampOrder; checking: boolean; check: () => void }) {
  const { copy, locale } = useCopy();
  const t = copy.cash.flow.order;
  const now = useClock(view.expiresAt !== null);
  const left = rampPaymentTimeLeft(view.expiresAt, now);
  const code = view.scannable?.payload ?? view.pasteCode?.value ?? null;
  const [unsaved, setUnsaved] = useState(false);
  const asked = view.action?.kind === "FIAT_PAYMENT" ? view.action.instructions : null;
  const amount = asked === null ? "" : `${localAmount(asked.amount, locale)} ${asked.currency}`;
  if (view.paymentClosed || left === 0) {
    return (
      <div className="flex flex-col gap-3">
        <Notice tone="danger" testId="order-closed">{t.closed}</Notice>
        <Paid checking={checking} check={check} />
      </div>
    );
  }
  const picture = view.scannable?.image ?? null;
  return (
    <section data-testid="order-pay" className="flex min-w-0 flex-col gap-3">
      {picture === null ? null : (
        <>
          <p className="text-center text-small leading-[1.45]">{t.scan}</p>
          {/* White in both lights: a code on a dark ground is not read. */}
          <div className="mx-auto w-full max-w-60 border border-edge bg-white p-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- it comes inside the order, and no address serves it */}
            <img data-testid="order-qr" src={sourceOf(picture)} alt={fill(t.qr, { amount })} className="block aspect-square w-full object-contain" />
          </div>
        </>
      )}
      {view.codeMissing ? <Notice tone="danger" testId="order-no-code">{t.noCode}</Notice> : null}
      {left === null ? null : <p role="timer" data-testid="order-left" className="numeric text-center text-small font-medium">{fill(t.left, { time: rampCountdown(left) })}</p>}
      {view.details.length === 0 ? null : <dl>{view.details.map(({ label, value }) => <Row key={label} label={label} value={<span className="break-all">{value}</span>} />)}</dl>}
      {view.note === null ? null : <p className="text-small leading-[1.45] text-muted">{view.note}</p>}
      <Paid checking={checking} check={check} />
      {picture === null && code === null ? null : (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2">
          {picture === null ? null : <button type="button" data-testid="order-save" onClick={() => void savePicture(picture, `potosi-${order.id.slice(-8)}`).then(() => setUnsaved(false), () => setUnsaved(true))} className={QUIET}>{t.save}</button>}
          {code === null ? null : <CopyCode code={code} />}
        </div>
      )}
      {unsaved ? <p role="alert" className="text-note text-danger">{t.saveFailed}</p> : null}
      {view.link === null ? null : <NetworkLink href={view.link}>{view.linkLabel ?? t.open}</NetworkLink>}
    </section>
  );
}

function Paid({ checking, check }: { checking: boolean; check: () => void }) {
  const t = useCopy().copy.cash.flow.order;
  return <button type="button" data-testid="order-paid" disabled={checking} aria-busy={checking || undefined} onClick={check} className={`${PRIMARY} ${checking ? BUTTON_OFF : ""}`}>{checking ? t.checking : t.paid}</button>;
}

function CopyCode({ code }: { code: string }) {
  const { copy } = useCopy();
  const { state, copyIt, whole } = useCopied<HTMLPreElement>(code);
  return (
    <>
      <button type="button" data-testid="order-copy" onClick={() => void copyIt()} className={QUIET}>{state === "copied" ? copy.cash.copied : copy.cash.flow.order.copyCode}</button>
      {state === "byHand" ? <pre ref={whole} className="col-span-full min-w-0 whitespace-pre-wrap break-all text-note">{code}</pre> : null}
    </>
  );
}

interface Halt extends Pick<Followed, "client" | "hand" | "onNew"> {
  order: RampOrder;
  again: () => void;
  wrong: ReactNode;
  retrying: boolean;
  retry: () => void;
}

/** Why it does not go on, in Pollar's words, and the one thing that helps. */
function Stopped({ client, order, hand, onNew, again, wrong, retrying, retry }: Halt) {
  const { copy, locale } = useCopy();
  const t = copy.cash.flow;
  const failure = order.failure!;
  const step = rampOrderRequirement(order, locale);
  const requote = rampCanRequote(order);
  const recovers = failure.resolutionAction === "set_up_recovery";
  const over = !isOpen(order);
  const support = rampFailureNeedsSupport(failure) ? client.getSupportContact() : null;
  const reason = rampFailureReason(failure, locale);
  const href = support?.url?.startsWith("https://") ? support.url : support?.email ? `mailto:${support.email}?subject=${encodeURIComponent(order.id)}` : null;
  return (
    <section role="alert" data-testid="order-stopped" className="flex min-w-0 flex-col gap-3 border border-danger p-3">
      <p className="text-body font-semibold">{order.state === "refunded" ? t.order.refunded : t.order.stopped}</p>
      {reason === null ? null : <p className="break-words text-small leading-[1.45]">{reason}</p>}
      <p className="break-words text-small leading-[1.45] text-muted">{rampOrderResolutionText(order, locale)}</p>
      {wrong}
      {step?.action ? <button type="button" onClick={() => hand({ kind: "verify", requirement: step.requirement }, (finished) => finished && onNew(order))} className={PRIMARY}>{step.action}</button> : null}
      {recovers && !over ? <button type="button" onClick={() => hand({ kind: "recovery" }, again)} className={PRIMARY}>{copy.cash.recovery.button}</button> : null}
      {requote ? <button type="button" data-testid="order-requote" onClick={() => onNew(order)} className={PRIMARY}>{t.order.requote}</button> : null}
      {!over && !requote && rampOrderStopped(order) && failure.resolutionOwner === "END_USER" ? (
        <button type="button" data-testid="order-retry" disabled={retrying} onClick={retry} className={`${BUTTON_SHAPE} ${recovers ? BUTTON.quiet : BUTTON.primary} ${retrying ? BUTTON_OFF : ""}`}>{t.order.retry}</button>
      ) : null}
      {href === null ? null : <a href={href} target="_blank" rel="noopener noreferrer" className={QUIET}>{t.order.support}</a>}
    </section>
  );
}

/** Only while nothing has moved, and never with one press. */
function Cancel({ client, order, take }: { client: Ramps; order: RampOrder; take: (order: RampOrder) => void }) {
  const { copy, locale } = useCopy();
  const t = copy.cash.flow;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  if (!canCancel(order)) return null;
  async function cancel() {
    setBusy(true);
    try {
      take(await client.cancelRampOrder(order.id));
    } catch (error) {
      setProblem(problemOf(error, t, locale));
      setAsking(false);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex flex-col gap-2">
      {problem === null ? null : <p role="alert" className="text-small text-danger">{problem}</p>}
      {asking ? (
        <>
          <p className="text-center text-small">{t.order.cancelNote}</p>
          <button type="button" data-testid="order-cancel-sure" disabled={busy} onClick={() => void cancel()} className={`${QUIET} !text-danger`}>{t.order.cancelSure}</button>
        </>
      ) : (
        <button type="button" data-testid="order-cancel" onClick={() => setAsking(true)} className={`${BUTTON_SHAPE} ${BUTTON.plain}`}>{t.order.cancel}</button>
      )}
    </div>
  );
}
