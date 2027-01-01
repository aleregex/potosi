"use client";

import {
  isPollarNetworkError,
  rampNoRouteText,
  rampQuoteFields,
  rampQuoteRate,
  rampRequirementCopy,
  rampRequoteRequest,
  rampRouteRejectionText,
  rampTrustlineAsset,
  rampTrustlineErrorText,
  rampWalletStep,
  serverNow,
  type RampOrder,
  type RampQuote,
  type RampQuoteRejection,
  type RampQuoteRequest,
  type RampRoute,
} from "@pollar/core";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { AmountField, useAmount, type AmountInput } from "@/app/first/amount-field";
import { agree, agreementEnds } from "@/app/first/agreed";
import { BUTTON, BUTTON_OFF, BUTTON_SHAPE } from "@/app/first/button-look";
import { SheetFoot } from "@/app/first/parts";
import { Notice, Row } from "@/app/ui/primitives";
import { appPaysFees, isOpen, localAmount, movable, orderEnds, plainAmount } from "@/lib/cash";
import { forgetPayee, keepPayee, keptPayee, type Payee } from "@/lib/cash-payee";
import { fill } from "@/lib/i18n";
import { SCALE, formatExact, readAmount } from "@/lib/potosi";
import { Head, type Side } from "./head";
import { OrderProgress } from "./order-progress";
import { ForgetButton, PayeeForm, Remember, fieldName, fits, payeeFor, shownValue } from "./payee-form";
import { codeOf, orderOf, price, problemOf, type PollarTask, type Priced, type Ramps } from "./ramp";

/** Pollar's own windows are a download apart: most orders need none. */
const PollarWindow = dynamic(() => import("./pollar-window"), { ssr: false });

const PRIMARY = `${BUTTON_SHAPE} ${BUTTON.primary}`;
const DIRECTION = { buy: "ONRAMP", sell: "OFFRAMP" } as const;

interface Flow {
  client: Ramps;
  apiKey: string;
  side: Side;
  /** The wallet that is signed in. What was kept of a bank is kept under it. */
  address: string;
  route: Pick<RampRoute, "fiat" | "asset">;
  /** What the network says the wallet holds. null when it could not be read, undefined while it is. */
  usdc: bigint | null | undefined;
  orders: RampOrder[];
  /** The order to open on. */
  orderId?: string;
  /** Read again what an order changed. */
  onMoved: () => void;
  /** Over the amount, and under it. Both are gone once it goes on. */
  above?: ReactNode;
  below?: ReactNode;
}

/** Bolivianos in or out, in the app's own screens: the amount and its price, the bank, a last look, and the order until it ends. */
export function CashFlow({ orderId, ...flow }: Flow) {
  const { client, side, apiKey, onMoved } = flow;
  const [followed, setFollowed] = useState<{ id: string; first: RampOrder | null } | null>(orderId === undefined ? null : { id: orderId, first: null });
  const [round, setRound] = useState<{ turn: number; initial: bigint | null }>({ turn: 0, initial: null });
  const [handed, setHanded] = useState<{ task: PollarTask; then: (finished: boolean) => void } | null>(null);
  const hand = useCallback((task: PollarTask, then: (finished: boolean) => void) => setHanded({ task, then }), []);
  const startAgain = (order?: RampOrder) => {
    const again = order === undefined ? null : rampRequoteRequest(order);
    const read = again === null ? null : readAmount(again.amount.value, "en");
    setFollowed(null);
    setRound(({ turn }) => ({ turn: turn + 1, initial: read !== null && "amount" in read ? read.amount : null }));
    onMoved();
  };
  return (
    <>
      {followed === null ? (
        <NewOrder
          key={round.turn}
          {...flow}
          initial={round.initial}
          hand={hand}
          follow={(id, first) => {
            setFollowed({ id, first });
            onMoved();
          }}
        />
      ) : (
        <OrderProgress key={followed.id} client={client} id={followed.id} first={followed.first} side={side} onMoved={onMoved} onNew={startAgain} hand={hand} />
      )}
      {handed === null ? null : (
        <PollarWindow
          apiKey={apiKey}
          task={handed.task}
          onOver={(finished) => {
            setHanded(null);
            handed.then(finished);
          }}
        />
      )}
    </>
  );
}

const WAIT_TO_ASK_MS = 400;
/** A price this close to its end would be refused on its way. */
const MARGIN_MS = 3_000;
const expired = (quote: RampQuote): boolean => Date.parse(quote.expiresAt) - serverNow() < MARGIN_MS;

interface Asked {
  /** What it answers. An answer to another amount is not shown. */
  of: string;
  priced: Priced | null;
  error: unknown;
}

/** The price of what is typed, asked again when it ends, while `live`. */
function usePrice(client: Ramps, request: RampQuoteRequest | null, live: boolean) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const [turn, setTurn] = useState(0);
  const of = request === null ? "" : JSON.stringify(request);
  const latest = useRef(of);
  useEffect(() => {
    latest.current = of;
  }, [of]);
  const ask = useCallback(async (): Promise<Priced> => {
    try {
      const priced = await price(client, JSON.parse(of) as RampQuoteRequest);
      if (latest.current === of) setAsked({ of, priced, error: null });
      return priced;
    } catch (error) {
      if (latest.current === of) setAsked({ of, priced: null, error });
      throw error;
    }
  }, [client, of]);
  useEffect(() => {
    if (of === "" || !live) return;
    const timer = setTimeout(() => void ask().catch(() => {}), WAIT_TO_ASK_MS);
    return () => clearTimeout(timer);
  }, [ask, of, live, turn]);
  const current = asked !== null && asked.of === of ? asked : null;
  const ends = current?.priced?.quote?.expiresAt ?? null;
  useEffect(() => {
    if (ends === null || !live) return;
    const timer = setTimeout(() => setTurn((now) => now + 1), Math.max(1_000, Date.parse(ends) - serverNow() - MARGIN_MS));
    return () => clearTimeout(timer);
  }, [ends, live]);
  return { ...(current ?? { priced: null, error: null }), ask, retry: () => setTurn((now) => now + 1) };
}

/** More than any order: what Pollar takes at most is in its answer. */
const ANY = 10n ** 9n * SCALE;
const BOB_CENT = SCALE / 100n;

type Step = "amount" | "payee" | "review";

interface New extends Omit<Flow, "orderId" | "apiKey" | "onMoved"> {
  initial: bigint | null;
  hand: (task: PollarTask, then: (finished: boolean) => void) => void;
  follow: (id: string, first: RampOrder | null) => void;
}

function NewOrder({ client, side, address, route, usdc, orders, above, below, initial, hand, follow }: New) {
  const { copy, locale } = useCopy();
  const t = copy.cash.flow;
  const direction = DIRECTION[side];
  const [step, setStep] = useState<Step>("amount");
  const most = side === "buy" ? ANY : movable(usdc ?? 0n);
  const input = useAmount(initial, most);
  const cents = side === "buy" && input.amount % BOB_CENT !== 0n;
  const amount = cents ? 0n : side === "sell" ? movable(input.amount) : input.amount;
  const request = useMemo<RampQuoteRequest | null>(
    () => (amount === 0n ? null : { direction, fiat: route.fiat, asset: route.asset, amount: { value: plainAmount(amount), denomination: "in" } }),
    [amount, direction, route],
  );
  const { priced, error, ask, retry } = usePrice(client, request, step === "amount");
  const quote = priced?.quote ?? null;
  const fields = useMemo(() => (quote === null ? [] : rampQuoteFields(quote, locale)), [quote, locale]);

  const [payee, setPayee] = useState<Payee>(() => keptPayee(address) ?? {});
  const [kept, setKept] = useState(() => keptPayee(address) !== null);
  const [remember, setRemember] = useState(kept);
  const [forgotten, setForgotten] = useState(false);
  const complete = fields.every((field) => fits(field, payee));
  const forget = () => {
    forgetPayee(address);
    setPayee({});
    setKept(false);
    setRemember(false);
    setForgotten(true);
    setStep("payee");
  };
  const choose = (on: boolean) => {
    setRemember(on);
    // Taking the mark off is enough: what was kept goes at that moment.
    if (!on && kept) {
      forgetPayee(address);
      setKept(false);
    }
  };

  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ tone: "info" | "danger"; text: string; recovery?: boolean } | null>(null);
  const to = (next: Step) => {
    setSaid(null);
    setForgotten(false);
    setStep(next);
  };

  /** The price that was on screen is over: the new one is shown, and nothing is ordered until it is confirmed. */
  async function renew() {
    const next = await ask();
    if (next.quote === null) return to("amount");
    const asks = rampQuoteFields(next.quote, locale);
    setStep(asks.every((field) => fits(field, payee)) ? "review" : "payee");
    setSaid({ tone: "info", text: t.quote.new });
  }

  function made(order: RampOrder) {
    if (remember && fields.length > 0) keepPayee(address, payeeFor(fields, payee));
    follow(order.id, order);
  }

  async function confirm(now: RampQuote) {
    if (busy) return;
    setBusy(true);
    setSaid(null);
    try {
      if (expired(now)) return await renew();
      try {
        made(await client.createRampOrder({ quoteId: now.quoteId, ...(fields.length === 0 ? {} : { payee: payeeFor(fields, payee) }) }));
      } catch (reason) {
        const code = codeOf(reason);
        if (code === "SDK_RAMPS_QUOTE_EXPIRED" || code === "SDK_RAMPS_QUOTE_NOT_FOUND") return await renew();
        // The answer was lost, and the order may be there.
        const there = isPollarNetworkError(reason) ? await orderOf(client, direction, now) : null;
        if (there !== null) return made(there);
        if (code === "VALIDATION_ERROR" && fields.length > 0) {
          setStep("payee");
          return setSaid({ tone: "danger", text: t.errors.payee });
        }
        throw reason;
      }
    } catch (reason) {
      setSaid({ tone: "danger", text: problemOf(reason, t, locale), recovery: codeOf(reason) === "SDK_WALLET_RECOVERY_REQUIRED" });
    } finally {
      setBusy(false);
    }
  }

  const saying =
    said === null ? null : (
      <Notice tone={said.tone === "danger" ? "danger" : undefined} testId="cash-said">
        <p role="alert">{said.text}</p>
        {said.recovery ? <button type="button" onClick={() => hand({ kind: "recovery" }, () => setSaid(null))} className={`${BUTTON_SHAPE} ${BUTTON.quiet} mt-2`}>{copy.cash.recovery.button}</button> : null}
      </Notice>
    );

  if (step === "payee" && quote !== null) {
    return (
      <form
        data-testid="cash-payee"
        noValidate
        className="flex min-w-0 flex-col gap-5"
        onSubmit={(event) => {
          event.preventDefault();
          if (complete) to("review");
        }}
      >
        <Head side={side} title={t.title.payee} onBack={() => to("amount")} />
        {saying}
        {forgotten ? <p role="status" data-testid="payee-forgotten" className="text-small text-muted">{t.payee.forgotten}</p> : null}
        <PayeeForm fields={fields} payee={payee} onChange={(key, value) => setPayee((now) => ({ ...now, [key]: value }))} />
        <Remember on={remember} set={choose} kept={kept} forget={forget} />
        <p className="text-pretty text-note leading-[1.45] text-muted">{t.sheetNote}</p>
        <SheetFoot>
          <button type="submit" data-testid="payee-next" disabled={!complete} className={`${PRIMARY} ${complete ? "" : BUTTON_OFF}`}>{t.go}</button>
        </SheetFoot>
      </form>
    );
  }

  if (step === "review" && quote !== null) {
    const signs = quote.legs.some(({ wallet }) => wallet?.signs);
    return (
      <div data-testid="cash-review" className="flex min-w-0 flex-col gap-5">
        <Head side={side} title={t.title.review} onBack={() => to(side === "sell" && !kept && fields.length > 0 ? "payee" : "amount")} />
        {saying}
        <Price quote={quote} side={side} route={route} give />
        {fields.length === 0 ? null : (
          <section className="flex min-w-0 flex-col gap-2">
            <h4 className="text-small font-medium">{t.payee.to}</h4>
            <dl data-testid="review-payee" className="border border-line px-3">
              {fields.filter(({ key }) => (payee[key] ?? "").trim() !== "").map((field) => (
                <Row key={field.key} label={fieldName(field, t.payee)} value={<span className="[overflow-wrap:anywhere]">{shownValue(field, payee, t.payee)}</span>} />
              ))}
            </dl>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2">
              <button type="button" data-testid="payee-change" onClick={() => to("payee")} className={`${BUTTON_SHAPE} ${BUTTON.quiet}`}>{t.payee.change}</button>
              {kept ? <ForgetButton forget={forget} /> : null}
            </div>
          </section>
        )}
        {side === "buy" ? <p className="text-small leading-[1.45] text-muted">{t.review.qr}</p> : signs ? <p className="text-small leading-[1.45] text-muted">{t.review.signs}</p> : null}
        <SheetFoot>
          <button type="button" data-testid="cash-confirm" disabled={busy} aria-busy={busy || undefined} onClick={() => void confirm(quote)} className={`${PRIMARY} ${busy ? BUTTON_OFF : ""}`}>
            {busy ? t.review.working : side === "buy" ? t.review.pay : t.review.send}
          </button>
        </SheetFoot>
      </div>
    );
  }

  const going = orders.filter((order) => order.direction === direction && isOpen(order));
  const usdcIs = (value: bigint) => `${formatExact(value, locale)} USDC`;
  const available = usdc === undefined ? t.amount.reading : usdc === null ? t.amount.unread : fill(t.amount.available, { amount: usdcIs(usdc) });
  return (
    <div data-testid="cash-amount-step" className="flex min-w-0 flex-col gap-5">
      <Head side={side} lead />
      {going.map((order) => <Resume key={order.id} order={order} open={() => follow(order.id, order)} />)}
      {above}
      {saying}
      {side === "buy" ? (
        <BobField input={input} cents={cents} />
      ) : usdc === 0n ? (
        <p data-testid="cash-none" className="text-body">{t.amount.none}</p>
      ) : (
        <div data-testid="cash-balance">
          <AmountField id="cash-amount" label={t.amount.sell} unit="usdc" input={input} hint={available} above={usdc == null ? available : fill(t.amount.above, { amount: usdcIs(usdc) })} />
        </div>
      )}
      {quote !== null ? <Price quote={quote} side={side} route={route} /> : request === null ? null : error !== null ? (
        <Notice tone="danger" testId="cash-price-failed">
          <p role="alert">{problemOf(error, t, locale)}</p>
          <button type="button" onClick={retry} className={`${BUTTON_SHAPE} ${BUTTON.quiet} mt-2`}>{copy.cash.again}</button>
        </Notice>
      ) : priced !== null ? (
        <NoRoute client={client} rejected={priced.rejected} hand={hand} retry={retry} />
      ) : (
        <p role="status" className="text-small text-muted">{t.quote.asking}</p>
      )}
      <SheetFoot>
        <button type="button" data-testid="cash-next" disabled={quote === null} onClick={() => to(complete ? "review" : "payee")} className={`${PRIMARY} ${quote === null ? BUTTON_OFF : ""}`}>
          {request === null ? t.quote.type : t.go}
        </button>
      </SheetFoot>
      {below}
    </div>
  );
}

/** An order that is not over, first of all: making a second one by mistake costs money. */
function Resume({ order, open }: { order: RampOrder; open: () => void }) {
  const { copy, locale } = useCopy();
  const t = copy.cash.flow.resume;
  const ends = orderEnds(order, locale);
  return (
    <section data-testid="cash-resume" className="flex min-w-0 flex-col gap-3 border border-edge p-3">
      <div className="min-w-0">
        <p className="text-body font-semibold">{t.title}</p>
        <p className="numeric break-words text-small text-muted">{ends === null ? order.id : `${ends.paid} → ${ends.received}`} · {copy.cash.orders.state[order.state]}</p>
      </div>
      <button type="button" data-testid="cash-resume-go" onClick={open} className={`${BUTTON_SHAPE} ${BUTTON.quiet}`}>{t.button}</button>
    </section>
  );
}

function BobField({ input, cents }: { input: AmountInput; cents: boolean }) {
  const { copy, locale } = useCopy();
  const t = copy.cash.flow.amount;
  const { fault } = input;
  const problem = cents || fault === "tooManyDecimals" ? t.cents : fault === "marks" ? fill(copy.amount.marks, { example: formatExact((12_345n * SCALE) / 10n, locale) }) : fault === null ? null : copy.amount.notANumber;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor="cash-amount" className="text-small font-medium">{t.buy}</label>
      <div className={`flex min-h-14 items-center gap-2 border bg-field px-3.5 focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-ink ${problem === null ? "border-ink" : "border-danger"}`}>
        <input
          id="cash-amount"
          data-testid="cash-amount"
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          value={input.text}
          aria-describedby={problem === null ? undefined : "cash-amount-problem"}
          aria-invalid={problem === null ? undefined : true}
          onChange={(event) => input.type(event.target.value)}
          className="numeric h-[52px] w-0 min-w-0 flex-1 border-0 bg-transparent text-[28px] font-medium leading-[1.1] !outline-none placeholder:text-muted/60"
        />
        <span aria-hidden="true" className="text-body text-muted">BOB</span>
      </div>
      {problem === null ? null : <p id="cash-amount-problem" role="alert" data-testid="cash-amount-problem" className="text-small text-danger">{problem}</p>}
    </div>
  );
}

/** What Pollar offers, as it said it: nothing here is worked out by the app but the words. */
function Price({ quote, side, route, give = false }: { quote: RampQuote; side: Side; route: Flow["route"]; give?: boolean }) {
  const { copy, locale } = useCopy();
  const t = copy.cash.flow.quote;
  const fiat = route.fiat.currency;
  const { code } = route.asset;
  const { rate, fees } = rampQuoteRate(quote, { direction: DIRECTION[side], assetCode: code, fiatCurrency: fiat, language: locale });
  const [gives, gets] = side === "buy" ? [fiat, code] : [code, fiat];
  return (
    <section data-testid="cash-price" className="min-w-0 border border-edge p-3">
      {give ? <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-body"><span className="text-muted">{side === "buy" ? t.give : t.send}</span><span data-testid="cash-gives" className="numeric font-medium">{localAmount(quote.amountIn, locale)} {gives}</span></p> : null}
      <p className="flex flex-wrap items-baseline justify-between gap-x-3">
        <span className="text-body text-muted">{t.receive}</span>
        <span data-testid="cash-receives" aria-live="polite" className="numeric text-head font-semibold">{localAmount(quote.amountOut, locale)} {gets}</span>
      </p>
      <dl className="mt-2 border-t border-line pt-1">
        {rate === null ? null : <Row label={t.rate} value={rate} />}
        {fees === null || fees.length === 0 ? null : <Row label={t.fee} value={fees} />}
        {quote.etaSeconds ? <Row label={t.time} value={fill(t.minutes, { count: Math.max(1, Math.round(quote.etaSeconds / 60)) })} /> : null}
      </dl>
      {appPaysFees(quote) ? <p data-testid="cash-free" className="text-small font-medium text-positive">{t.free}</p> : null}
      <p className="text-note leading-[1.45] text-muted">{t.about}</p>
    </section>
  );
}

/** Why there is no price, and the one thing that would give it: accepting an asset, a step of the wallet, or one of Pollar's checks. */
function NoRoute({ client, rejected, hand, retry }: { client: Ramps; rejected: RampQuoteRejection[]; hand: New["hand"]; retry: () => void }) {
  const { copy, locale } = useCopy();
  const t = copy.cash.flow;
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  async function run(work: () => Promise<"again" | PollarTask | { text: string }>) {
    setBusy(true);
    setProblem(null);
    agree(1);
    try {
      const next = await work();
      if (next === "again") retry();
      else if ("text" in next) setProblem(next.text);
      else hand(next, retry);
    } catch (error) {
      if (codeOf(error) === "SDK_RAMPS_WALLET_NOT_READY") hand({ kind: "approve" }, retry);
      else setProblem(problemOf(error, t, locale));
    } finally {
      agreementEnds();
      setBusy(false);
    }
  }

  const way = (() => {
    for (const one of rejected) {
      const { requirement } = one;
      if (requirement) {
        const { message, action } = rampRequirementCopy(requirement, locale);
        return { title: t.steps.verify, text: message, button: action, press: () => hand({ kind: "verify", requirement }, retry) };
      }
      const asset = rampTrustlineAsset(one);
      if (asset !== null) {
        const press = () =>
          run(async () => {
            const outcome = await client.setTrustline(asset);
            if (outcome.status === "error") return { text: rampTrustlineErrorText(outcome, asset.code, locale) };
            return outcome.status === "cosign_pending" ? { kind: "approve" } : "again";
          });
        return { title: null, text: rampRouteRejectionText(one.failure, locale), button: fill(t.steps.trust, { asset: asset.code }), press };
      }
      const step = rampWalletStep(one, locale);
      if (step !== null) {
        const press = () => run(async () => ((await client.runRampWalletStep(step)).recoveryRequired ? { kind: "recovery" } : "again"));
        return { title: null, text: rampRouteRejectionText(one.failure, locale), button: step.label, press };
      }
    }
    const text = rejected.length === 1 ? rampRouteRejectionText(rejected[0].failure, locale) : rampNoRouteText(rejected, locale);
    return { title: null, text, button: null, press: retry };
  })();
  return (
    <section data-testid="cash-no-route" className="flex min-w-0 flex-col gap-3 border border-edge p-3">
      {way.title === null ? null : <p className="text-body font-semibold">{way.title}</p>}
      <p role="status" className="break-words text-small leading-[1.45]">{way.text}</p>
      {problem === null ? null : <p role="alert" className="text-small text-danger">{problem}</p>}
      {way.button === null ? null : <button type="button" data-testid="cash-no-route-go" disabled={busy} onClick={() => void way.press()} className={`${BUTTON_SHAPE} ${BUTTON.quiet}`}>{busy ? t.steps.working : way.button}</button>}
    </section>
  );
}
