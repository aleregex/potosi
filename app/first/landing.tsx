"use client";

import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { LIVE_PARAMS, formatShare } from "@/lib/potosi";
import { useCloseDelay } from "./figures";
import { ButtonLink, OpenLine } from "./parts";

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

/** Three answers of a sentence or two, readable without a tap, each beside its picture. What else is true about each is one tap away, and in the page from the start. */
export function Questions() {
  const { copy, locale } = useCopy();
  const t = copy.enter.questions;
  const share = (bps: number) => formatShare(bps, locale);
  const { sellFeeBps, redeemFeeBps, redeemFromMinLtvBps, closeLtvBps } = LIVE_PARAMS;
  const delay = useCloseDelay();
  const answers = [
    { id: "yield", ...t.yield },
    { id: "cost", ...t.cost, more: fill(t.cost.more, { sell: share(sellFeeBps), swap: share(redeemFeeBps) }) },
    { id: "risk", ...t.risk, text: fill(t.risk.text, { line: share(closeLtvBps), delay }), more: fill(t.risk.more, { swap: share(redeemFromMinLtvBps) }) },
  ] as const;
  return (
    <section className="flex flex-col gap-8 lg:gap-14" data-testid="questions">
      {answers.map(({ id, title, text, more }) => (
        <div key={id} className="group grid items-center gap-5 border-t border-edge pt-7 lg:grid-cols-2 lg:gap-x-[72px] lg:pt-14">
          <div className="flex flex-col gap-2.5 lg:group-even:order-2" data-testid={`question-${id}`}>
            <h2 className={HEADING}>{title}</h2>
            <p className="max-w-[540px] text-lead leading-[1.5]">{text}</p>
            <details data-testid={`more-${id}`}>
              <OpenLine className="mt-1.5">
                {copy.enter.more}
                <span className="sr-only">: {title}</span>
              </OpenLine>
              <p className="max-w-[540px] pb-1 pt-2.5 text-body leading-[1.5] text-muted">{more}</p>
            </details>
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

/** Where the name comes from. The picture is of the old mint, not of how digital dollars are made. */
export function TheName() {
  const { copy } = useCopy();
  const { title, text, more } = copy.enter.name;
  return (
    <section className="grid items-center gap-5 border-t border-edge pt-7 lg:grid-cols-2 lg:gap-x-[72px] lg:pt-14" data-testid="the-name">
      <div className="flex flex-col gap-2.5 lg:order-2">
        <h2 className={HEADING}>{title}</h2>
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
