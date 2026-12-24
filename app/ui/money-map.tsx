"use client";

import type { ReactNode } from "react";
import {
  DEFAULT_PARAMS,
  PTSI_SYMBOL,
  SCALE,
  formatAmount,
  formatBps,
  moneyMap,
  type Money,
  type MoneyMap as Proportions,
  type Move,
  type Pieces,
  type PriceInfo,
} from "@/lib/potosi";
import { Count } from "./count";

type Field = keyof Money;

const TEST_IDS: Record<Field, string> = {
  bond: "money-bonds",
  ptsi: "money-dollars",
  collateral: "money-locked",
  debt: "money-owed",
  paidOut: "money-paid",
};

export interface MoneyMapProps {
  /** null while the numbers have never been read. */
  money: Money | null;
  /** What the locked bonds are measured with. null while it is not known. */
  price?: Pick<PriceInfo, "mintPrice" | "maxLtvBps"> | null;
  /** How it was before the last movement. Changed numbers show both. */
  before?: Money | null;
  moves?: readonly Move[];
  /** Lets the pieces cross without leaving the amounts written on the way. */
  quiet?: boolean;
  /** Changes when the same movement happens again, so that it is seen again. */
  turn?: number;
  /** The limit in dollars, for the screen where dollars are asked for. */
  room?: { maxDebt: bigint; available: bigint };
  /** A visible line under the picture. */
  caption?: ReactNode;
  /** The value of the locked bonds, as the client gives it. */
  worth?: bigint;
  /** Zones one under another at every width, for a narrow column. */
  stacked?: boolean;
  testIds?: Partial<Record<Field, string>>;
}

/** The old value, only when the number on screen actually reads differently. */
function previous(money: Money | null, before: Money | null | undefined, field: Field): string | null {
  if (money === null || !before) return null;
  const old = formatAmount(before[field]);
  return old === formatAmount(money[field]) ? null : old;
}

function Amount({
  label,
  field,
  unit,
  hint,
  dark,
  small,
  money,
  before,
  testIds,
}: {
  label: string;
  field: Field;
  unit?: string;
  hint?: string;
  /** On the vault's green, with the color that stands for it in the vessel. */
  dark?: "bg-silver" | "bg-mint";
  small?: boolean;
} & Pick<MoneyMapProps, "money" | "before" | "testIds">) {
  const old = previous(money, before, field);
  const quiet = dark ? "text-on-greenback" : "text-muted";
  return (
    <div className="min-w-0">
      <p className={`flex flex-wrap items-center gap-x-1.5 text-[13px] ${quiet}`}>
        <span className={dark ? "inline-flex items-center gap-1.5" : ""}>
          {dark ? <span aria-hidden="true" className={`size-2.5 shrink-0 rounded-[2px] ${dark}`} /> : null}
          <span>{label}</span>
        </span>
        {old !== null ? (
          <del className="numeric">
            <span className="sr-only">was </span>
            {old}
          </del>
        ) : null}
      </p>
      <p className={`display mt-0.5 ${small ? "text-lg" : "text-2xl lg:text-[22px] xl:text-2xl"}`}>
        <span
          className={`inline-block ${old !== null && !dark ? "text-accent" : ""}`}
          data-testid={testIds?.[field] ?? TEST_IDS[field]}
          data-changed={old !== null ? "true" : undefined}
        >
          {money === null ? "…" : <Count value={money[field]} />}
        </span>
        {unit ? <span className={`ml-1 inline-block text-[13px] font-medium tracking-normal ${quiet}`}>{unit}</span> : null}
      </p>
      {hint ? <p className={`text-[13px] ${quiet}`}>{hint}</p> : null}
    </div>
  );
}

const PIECE_SHIFT = "transition-[clip-path] duration-[400ms] ease-out";
/** How much of piece `index` is there, from 0 to 1. */
const filled = ({ count }: Pieces, index: number) => Math.min(1, Math.max(0, count - index));
const cut = (part: number) => ({ clipPath: `inset(0 ${((1 - part) * 100).toFixed(1)}% 0 0)` });

/** A pile of silver bars. The outlines are the bars that are in the vault. */
export function Bars({ here, total }: { here: Pieces; total: number }) {
  const slots = Math.max(1, Math.ceil(total));
  let base = 1;
  while ((base * (base + 1)) / 2 < slots) base += 1;
  const bars: { x: number; y: number }[] = [];
  for (let row = 0; bars.length < slots; row += 1) {
    for (let column = 0; column < base - row && bars.length < slots; column += 1) bars.push({ x: column * 34 + row * 17, y: 62 - row * 15 });
  }
  return (
    <svg viewBox={`0 0 ${base * 34} 78`} className="block h-16 max-w-full md:h-[78px]" preserveAspectRatio="xMinYMax meet" aria-hidden="true">
      {bars.map(({ x, y }, index) => (
        <g key={index} transform={`translate(${x + 1} ${y})`}>
          <path d="M4 0.5H27L31 13.5H0.5Z" className="fill-none stroke-silver" strokeDasharray="2 2" />
          <g className={PIECE_SHIFT} style={cut(filled(here, index))}>
            <path d="M4 0H27.5L32 14H0Z" className="fill-[#8b969d]" />
            <path d="M4 0H27.5L29 4.5H2.7Z" className="fill-[#dfe4e7]" />
            <path d="M2.7 4.5H29L31 11H0.9Z" className="fill-[#aab4ba]" />
          </g>
        </g>
      ))}
    </svg>
  );
}

/** The dollars, as coins of the same worth. */
function Coins({ here }: { here: Pieces }) {
  const slots = Math.max(1, Math.ceil(here.count));
  // Side by side while they fit, then one over the edge of the other.
  const step = slots <= 4 ? 38 : slots <= 10 ? Math.floor(138 / (slots - 1)) : 15;
  return (
    <svg viewBox={`0 0 ${Math.min(slots - 1, 9) * step + 34} 78`} className="block h-16 max-w-full md:h-[78px]" preserveAspectRatio="xMinYMax meet" aria-hidden="true">
      {Array.from({ length: slots }, (_, index) => {
        const row = Math.floor(index / 10);
        return (
          <g key={index} transform={`translate(${(index % 10) * step} ${row === 0 ? 43 : 6})`}>
            {index >= here.count ? (
              <circle cx="17" cy="17" r="16" className="fill-none stroke-mint" strokeDasharray="2 2" />
            ) : (
              // The two pillars of the Spanish dollar that Potosí's mint struck.
              <g className={PIECE_SHIFT} style={cut(filled(here, index))}>
                <circle cx="17" cy="17" r="16.5" className="fill-greenback" />
                <circle cx="17" cy="17" r="15" className="fill-mint" />
                <circle cx="17" cy="17" r="12" className="fill-none stroke-mint-light" strokeWidth="1.2" strokeDasharray="1.2 1.7" />
                <path d="M11.5 11h4M11.5 23h4M13.5 11v12M18.5 11h4M18.5 23h4M20.5 11v12" className="fill-none stroke-mint-light" strokeWidth="1.6" />
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

const percent = (share: number) => `${(share * 100).toFixed(3)}%`;
const SLIDE = "transition-[left,width,right] duration-[400ms] ease-out";

/** The name of a mark on the vessel, written so that it ends at the mark. */
function MarkLabel({ at, children }: { at: number; children: ReactNode }) {
  return (
    <p className={`w-max max-w-full text-[13px] text-on-greenback ${SLIDE}`} style={at > 0.4 ? { marginLeft: "auto", marginRight: percent(1 - at) } : undefined}>
      {children}
    </p>
  );
}

/**
 * The vessel: its whole width is what the locked bonds are worth, filled with
 * the dollars owed. What passes today's limit turns amber, or red once it is
 * over the close line.
 */
function Vessel({ map, price }: { map: Proportions; price: MoneyMapProps["price"] }) {
  const { owed, limit, close, state } = map;
  const paused = !price || price.maxLtvBps === 0 || price.mintPrice === null;
  const inside = limit === null ? owed : Math.min(owed, limit);
  const limitLabel = (
    <>
      Today&apos;s limit{" "}
      <span className="numeric font-semibold text-white" data-testid="limit-percent">
        {paused ? "paused" : formatBps(price.maxLtvBps)}
      </span>
    </>
  );

  if (map.empty) {
    return (
      <div className="flex flex-1 flex-col justify-center">
        <MarkLabel at={1}>{limitLabel}</MarkLabel>
        <div className="mt-1.5 flex max-h-36 min-h-12 flex-1 items-center justify-center rounded border border-dashed border-on-greenback">
          <p className="text-[15px] font-semibold" data-testid="empty-notice">
            Nothing locked yet
          </p>
        </div>
        {/* As tall as the name of the close line, which takes this place once something is locked. */}
        <p className="mt-1.5 text-[13px]" aria-hidden="true">
          &nbsp;
        </p>
      </div>
    );
  }

  const seams = Array.from({ length: Math.ceil(map.lockedBars.count) - 1 }, (_, index) => (index + 1) / map.lockedBars.count);
  return (
    <div className="flex flex-1 flex-col justify-center">
      <MarkLabel at={limit ?? 1}>{limitLabel}</MarkLabel>
      <div
        className="relative mt-1.5 min-h-12 max-h-36 flex-1"
        role="meter"
        aria-label="Dollars you owe, as a share of what your locked bonds are worth"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(owed * 100)}
      >
        <div className="absolute inset-0 overflow-hidden rounded bg-silver">
          {seams.map((at) => (
            <span key={at} className="absolute inset-y-0 w-px bg-muted/50" style={{ left: percent(at) }} />
          ))}
          <div className={`absolute inset-y-0 left-0 bg-mint ${SLIDE}`} style={{ width: percent(inside) }} />
          {state === "fine" ? null : (
            <div
              className={`absolute inset-y-0 ${SLIDE} ${state === "above-close" ? "bg-signal" : "bg-amber"}`}
              style={{ left: percent(inside), width: percent(owed - inside) }}
            />
          )}
          <div className="absolute inset-x-0 top-0 h-2.5 bg-white/35" />
          {owed > 0 ? <span className={`absolute inset-y-0 w-[3px] -translate-x-full bg-ink ${SLIDE}`} style={{ left: percent(owed) }} /> : null}
        </div>
        {limit === null ? null : (
          <span className={`absolute -top-1.5 bottom-0 flex w-[3px] -translate-x-full flex-col ${SLIDE}`} style={{ left: percent(limit) }}>
            <span className="h-1.5 bg-white" />
            <span className="flex-1 bg-ink" />
          </span>
        )}
        {close === null ? null : (
          <span className={`absolute -bottom-1.5 top-0 flex w-[3px] flex-col ${SLIDE}`} style={{ left: percent(close) }}>
            <span className="flex-1 bg-signal" />
            <span className="h-1.5 bg-white" />
          </span>
        )}
      </div>
      <div className="mt-1.5">
        {close === null ? (
          <p className="text-[13px]">&nbsp;</p>
        ) : (
          <MarkLabel at={close}>
            Close line <span className="numeric font-semibold text-white">{formatBps(DEFAULT_PARAMS.closeLtvBps)}</span>
          </MarkLabel>
        )}
      </div>
    </div>
  );
}

interface Way {
  word: string;
  move?: Move;
  /** Away from the left side, or back to it. */
  onward: boolean;
}

/** What goes between two zones, in both directions, with whatever just went. */
function Lane({ ways, stacked, quiet, turn }: { ways: [Way, Way]; stacked?: boolean; quiet?: boolean; turn?: number }) {
  return (
    <div
      className={`relative flex shrink-0 justify-around gap-2 px-4 ${stacked ? "h-10" : "h-10 md:h-auto md:w-[68px] xl:w-[88px] md:flex-col md:justify-center md:gap-5 md:px-1.5"}`}
    >
      {ways.map(({ word, move, onward }) => {
        const pointer = onward ? (
          <path d="M0 5H92M85 0.8 93 5 85 9.2" />
        ) : (
          <path d="M100 5H8M15 0.8 7 5 15 9.2" />
        );
        const shown = move !== undefined && !quiet;
        const crossing = (level: boolean) =>
          move ? <Crossing key={`${turn}-${move.unit}-${move.amount}`} unit={move.unit} onward={onward} level={level} /> : null;
        return (
          <div key={word} className={`relative flex flex-1 items-center gap-2 ${stacked ? "justify-center" : "justify-center md:flex-none md:flex-col md:gap-1"}`}>
            {/* The way itself: upright between stacked zones, level between zones side by side. */}
            <span className={`relative shrink-0 ${stacked ? "" : "md:hidden"}`}>
              <svg viewBox="0 0 10 44" className={`h-9 w-2.5 ${shown ? "text-accent" : "text-muted/70"}`} fill="none" stroke="currentColor" strokeWidth={shown ? 2.4 : 1.2} aria-hidden="true">
              {onward ? <path d="M5 0V42M0.8 35 5 43 9.2 35" /> : <path d="M5 44V2M0.8 9 5 1 9.2 9" />}
            </svg>
              {crossing(false)}
            </span>
            {shown ? (
              <p className={`text-[13px] font-bold leading-tight text-accent ${stacked ? "" : "md:text-center"}`} data-testid="money-move" data-way={onward ? "right" : "left"}>
                <span className="numeric">{formatAmount(move.amount)}</span> {move.unit}
              </p>
            ) : (
              <p className={`text-[13px] leading-tight text-muted ${stacked ? "" : "md:text-center"}`} aria-hidden="true">
                {word}
              </p>
            )}
            {stacked ? null : (
              <span className="relative hidden w-full md:block">
                <svg viewBox="0 0 100 10" className={`block h-2.5 w-full ${shown ? "text-accent" : "text-muted/70"}`} fill="none" stroke="currentColor" strokeWidth={shown ? 2.4 : 1.2} aria-hidden="true">
                  {pointer}
                </svg>
                {crossing(true)}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** One bar or coin that goes along the way once. */
function Crossing({ unit, onward, level }: { unit: Move["unit"]; onward: boolean; level: boolean }) {
  const look = unit === "bonds" ? "h-2.5 w-5 rounded-[2px] bg-[#8b969d] outline outline-1 outline-white" : "size-3.5 rounded-full border-2 border-greenback bg-mint";
  const way = level ? "top-1/2 motion-safe:animate-cross-x" : "left-1/2 motion-safe:animate-cross-y";
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 opacity-0 ${way} ${look} ${onward ? "" : "[animation-direction:reverse]"}`}
    />
  );
}

function describeMove(move: Move): string {
  const [from, to] = move.lane === "payee" ? ["the vault", "the person you paid"] : ["your wallet", "the vault"];
  return `${formatAmount(move.amount)} ${move.unit} from ${move.forward ? from : to} to ${move.forward ? to : from}`;
}

/** The whole picture in words, for people who do not see it. */
function describe(money: Money | null, moves: readonly Move[], map: Proportions | null, price: MoneyMapProps["price"]): string {
  if (money === null) return "Reading your numbers.";
  const parts = [
    `Your wallet: ${formatAmount(money.bond)} bonds and ${formatAmount(money.ptsi)} dollars.`,
    `The vault: ${formatAmount(money.collateral)} locked bonds, and you owe ${formatAmount(money.debt)} dollars.`,
  ];
  if (map !== null && map.limit !== null && price) {
    const limit = price.maxLtvBps === 0 ? "Getting dollars is paused" : `Today's limit is ${formatBps(price.maxLtvBps)} of what the locked bonds are worth`;
    parts.push(`${limit}, and the close line is ${formatBps(DEFAULT_PARAMS.closeLtvBps)}.`);
  }
  if (money.paidOut > 0n) parts.push(`Paid out: ${formatAmount(money.paidOut)} dollars.`);
  if (moves.length > 0) parts.push(`Just moved: ${moves.map(describeMove).join(", and ")}.`);
  return parts.join(" ");
}

const whole = (amount: bigint) => formatAmount(amount, { minDecimals: 0, maxDecimals: 0 });

const NOTHING: Money = { bond: 0n, ptsi: 0n, collateral: 0n, debt: 0n, paidOut: 0n };

/** A side of the picture: whose it is, its numbers and what they look like. */
function Wallet({ children, art, scale, stacked, beside }: { children: ReactNode; art: ReactNode; scale: string; stacked?: boolean; beside?: ReactNode }) {
  return (
    <div className={`flex min-w-0 justify-between gap-3 px-4 py-2.5 ${stacked ? "" : "md:flex-1 md:basis-0 md:flex-col md:px-3 md:py-4 xl:px-4"}`}>
      <div className="min-w-0 space-y-2">
        <p className="text-[15px] font-semibold">Your wallet</p>
        {children}
      </div>
      {beside}
      {/* Between stacked zones there is room for one thing next to the number. */}
      <div className={`min-w-0 flex-col justify-end ${!beside ? "flex" : stacked ? "hidden" : "hidden md:flex"}`}>
        {art}
        <p className={`mt-1.5 text-[13px] text-muted ${stacked ? "hidden" : "hidden md:block"}`}>{scale}</p>
      </div>
    </div>
  );
}

/**
 * Where the money is: bonds in the wallet, the vault, dollars in the wallet.
 * Purely presentational. The numbers were read through PotosiClient, and the
 * proportions come from `moneyMap`.
 */
export function MoneyMap({ money, price = null, before, moves = [], quiet, turn, room, caption, worth, stacked, testIds }: MoneyMapProps) {
  const shared = { money, before, testIds };
  const map = moneyMap(money ?? NOTHING, price);
  const total = map.walletBars.count + map.lockedBars.count;
  const bonds = (forward: boolean) => moves.find((move) => move.unit === "bonds" && move.forward === forward);
  const dollars = (forward: boolean) => moves.find((move) => move.lane === "vault" && move.unit === "PTSI" && move.forward === forward);
  const paid = moves.find((move) => move.lane === "payee");

  return (
    <figure data-testid="money-picture" aria-busy={money === null}>
      <div className={`flex flex-col ${stacked ? "" : "md:flex-row md:items-stretch"}`}>
        <div className={`flex min-w-0 flex-col rounded-t-form bg-silver-light ${stacked ? "mx-3" : "mx-3 md:mx-0 md:my-4 md:flex-[1_0_0] md:flex-row md:rounded-l-form md:rounded-tr-none"}`}>
          <Wallet stacked={stacked} art={<Bars here={map.walletBars} total={total} />} scale={`One bar is ${whole(map.walletBars.each)} ${map.walletBars.each === SCALE ? "bond" : "bonds"}`}>
            <Amount label="Your bonds" field="bond" {...shared} />
          </Wallet>
          <Lane
            stacked={stacked}
            quiet={quiet}
            turn={turn}
            ways={[
              { word: "Lock", move: bonds(true), onward: true },
              { word: "Take out", move: bonds(false), onward: false },
            ]}
          />
        </div>

        <div className={`flex min-w-0 flex-col gap-2 rounded-form bg-greenback p-4 text-white sm:p-5 ${stacked ? "" : "md:flex-[1.5_0_0]"}`} data-testid="limit-card">
          <p className="text-[15px] font-semibold">The vault</p>
          <div className={`grid grid-cols-2 gap-x-3 ${worth === undefined ? "items-end" : ""}`}>
            <Amount
              label="Locked as collateral"
              field="collateral"
              dark="bg-silver"
              hint={worth !== undefined && worth > 0n ? `Worth $${formatAmount(worth)} and still earning` : undefined}
              {...shared}
            />
            <Amount label="Dollars you owe" field="debt" unit={PTSI_SYMBOL} dark="bg-mint" {...shared} />
          </div>
          <Vessel map={map} price={price} />
          {room ? (
            <dl className="numeric grid grid-cols-2 gap-x-3 border-t border-white/20 pt-3 text-[13px] text-on-greenback">
              <div>
                <dt>Limit</dt>
                <dd className="text-[15px] font-semibold text-white" data-testid="limit-max">
                  {formatAmount(room.maxDebt)} {PTSI_SYMBOL}
                </dd>
              </div>
              <div>
                <dt>You can still get</dt>
                <dd className="text-[15px] font-semibold text-white" data-testid="limit-available">
                  {formatAmount(room.available)} {PTSI_SYMBOL}
                </dd>
              </div>
            </dl>
          ) : null}
        </div>

        <div className={`flex min-w-0 flex-col rounded-b-form bg-mint-light ${stacked ? "mx-3" : "mx-3 md:mx-0 md:my-4 md:flex-[1_0_0] md:flex-row md:rounded-r-form md:rounded-bl-none"}`}>
          <Lane
            stacked={stacked}
            quiet={quiet}
            turn={turn}
            ways={[
              { word: "Dollars", move: paid ?? dollars(false), onward: true },
              { word: "Pay back", move: dollars(true), onward: false },
            ]}
          />
          <Wallet
            stacked={stacked}
            art={<Coins here={map.coins} />}
            scale={map.coins.count > 0 ? `One coin is ${whole(map.coins.each)} ${PTSI_SYMBOL}` : "\u00a0"}
            beside={
              money !== null && money.paidOut > 0n ? (
                <div className={`w-32 shrink-0 space-y-2 ${stacked ? "" : "md:w-auto md:space-y-0 md:border-t md:border-greenback/25 md:pt-2"}`} data-testid="money-paid-box">
                  <p className="text-[15px] font-semibold">Paid out</p>
                  <Amount label="To a supplier" field="paidOut" unit={PTSI_SYMBOL} small {...shared} />
                </div>
              ) : null
            }
          >
            <Amount label="Dollars you have" field="ptsi" unit={PTSI_SYMBOL} {...shared} />
          </Wallet>
        </div>
      </div>
      <figcaption>
        <span className="sr-only">{describe(money, moves, map, price)}</span>
        {caption ? <span className="mt-3 block text-[15px] text-muted">{caption}</span> : null}
      </figcaption>
    </figure>
  );
}
