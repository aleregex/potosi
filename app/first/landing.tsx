"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { fill } from "@/lib/i18n";
import { LIVE_PARAMS, formatShare, formatYearlyRate, type PriceInfo } from "@/lib/potosi";
import { Coin } from "./coin";
import { useCloseDelay } from "./figures";
import { Block, ButtonLink } from "./parts";

const HEADING = "font-serif text-[26px] font-semibold leading-[1.15] lg:text-[34px]";

/** The drawings under the first view. Each is a metaphor beside its text, never in its place: rates, costs and limits are only in words. */
const PICTURES = { buy: "buy-bonds", earn: "earn-yield", borrow: "borrow-dollars", yield: "treasury-source", cost: "loan-cost", risk: "risk-collateral", mint: "minting-process" } as const;

/** One of them, without a frame. It is asked for when it is about to be seen. */
function Vignette({ name, className = "" }: { name: keyof typeof PICTURES; className?: string }) {
  const { copy } = useCopy();
  return (
    // eslint-disable-next-line @next/next/no-img-element -- already in its final size and format
    <img src={`/landing/${PICTURES[name]}.webp`} alt={copy.enter.pictures[name]} width={900} height={600} loading="lazy" decoding="async" draggable={false} className={`reveal h-auto w-full select-none ${className}`} />
  );
}

/** How it works: three equal columns where there is room. Under them, who pays the yield. */
export function Steps() {
  const { copy } = useCopy();
  const { title, steps, yield: paid } = copy.account.strip;
  const pictures = ["buy", "earn", "borrow"] as const;
  return (
    <section data-testid="how-strip" className="flex flex-col gap-7 border-t border-edge pt-8 lg:gap-10 lg:pt-14">
      <h2 className={HEADING}>{title}</h2>
      <ol className="grid gap-9 lg:grid-cols-3 lg:gap-10">
        {steps.map(({ name, text }, index) => (
          <li key={name} className="flex flex-col gap-4">
            <Vignette name={pictures[index]} className="mx-auto max-w-[340px] lg:max-w-none" />
            <div className="flex flex-col gap-1">
              <h3 className="font-serif text-head font-semibold leading-[1.25]">
                <span className="numeric mr-2 font-medium text-muted">{index + 1}</span>
                {name}
              </h3>
              <p className="text-body leading-[1.5] text-muted">{text}</p>
            </div>
          </li>
        ))}
      </ol>
      <p className="border-t border-line pt-4 text-body leading-[1.45] text-positive">{paid}</p>
    </section>
  );
}

/** Three questions with their whole answer beside a picture: a sentence, and under it what else is true, one line each. `read` is the price that the server read. */
export function Questions({ read }: { read: PriceInfo | null }) {
  const { copy, locale } = useCopy();
  const { snapshot } = usePotosi();
  const t = copy.enter.questions;
  const price = snapshot?.price ?? read;
  const share = (bps: number) => formatShare(bps, locale);
  const { sellFeeBps, redeemFeeBps, redeemFromMinLtvBps, closeLtvBps } = LIVE_PARAMS;
  const delay = useCloseDelay();
  const answers = [
    { id: "yield", ...t.yield, figures: {} },
    { id: "cost", ...t.cost, figures: { sell: share(sellFeeBps), swap: share(redeemFeeBps) } },
    { id: "risk", ...t.risk, figures: { line: share(closeLtvBps), delay, swap: share(redeemFromMinLtvBps) } },
  ] as const;
  return (
    <section className="flex flex-col gap-8 lg:gap-14" data-testid="questions">
      {answers.map(({ id, title, text, also, figures }) => (
        <div key={id} className="group grid items-center gap-5 border-t border-edge pt-7 lg:grid-cols-2 lg:gap-x-[72px] lg:pt-14">
          <div className="flex flex-col gap-2.5 lg:group-even:order-2" data-testid={`question-${id}`}>
            <h2 className={HEADING}>{title}</h2>
            <p className="max-w-[540px] text-pretty text-lead leading-[1.5]">{fill(text, figures)}</p>
            <ul className="mt-1.5 max-w-[540px] divide-y divide-line border-t border-line text-body leading-[1.5] text-muted *:text-pretty *:py-2.5">
              {id === "yield" ? (
                <li className="font-medium text-positive" data-testid="enter-rate">
                  {price ? fill(t.yield.rate, { rate: formatYearlyRate(price.accrual.ratePerDay, locale) }) : <Block className="my-1 inline-block h-3.5 w-40 align-middle" />}
                </li>
              ) : null}
              {also.map((one) => (
                <li key={one}>{fill(one, figures)}</li>
              ))}
            </ul>
          </div>
          <Vignette name={id} className="mx-auto max-w-[340px] lg:max-w-[480px]" />
        </div>
      ))}
      <div className="lg:max-w-[360px]">
        <ButtonLink href="/proof" look="outlined" testId="enter-proof">
          {copy.enter.proof}
        </ButtonLink>
      </div>
    </section>
  );
}

/** Where the name comes from, with the seal that has the saying on its rim. The picture is of the old mint, not of how digital dollars are made. */
export function TheName() {
  const { copy } = useCopy();
  const { title, text, more } = copy.enter.name;
  return (
    <section className="grid items-center gap-5 border-t border-edge pt-7 lg:grid-cols-2 lg:gap-x-[72px] lg:pt-14" data-testid="the-name">
      <div className="flex flex-col gap-2.5 lg:order-2">
        <div className="flex max-w-[540px] items-center justify-between gap-5">
          <h2 className={HEADING}>{title}</h2>
          <Coin legend={copy.enter.coin} className="size-20 shrink-0 lg:size-24" />
        </div>
        <p className="max-w-[540px] text-lead leading-[1.5]">{text}</p>
        <div className="mt-1.5 w-fit">
          <ButtonLink href="/about" look="quiet" testId="enter-about">
            {more}
          </ButtonLink>
        </div>
      </div>
      <Vignette name="mint" className="mx-auto max-w-[340px] lg:max-w-[480px]" />
    </section>
  );
}
