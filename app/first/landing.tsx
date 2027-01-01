"use client";

import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { HOME } from "@/app/ui/places";
import { fill } from "@/lib/i18n";
import { LIVE_PARAMS, capabilitiesOf, formatShare, formatYearlyRate, type PriceInfo } from "@/lib/potosi";
import { useCloseDelay } from "./figures";
import { SilverCoin } from "./hero-picture";
import styles from "./landing.module.css";
import { Block, ButtonLink } from "./parts";

/** The drawings under the steps. Each is a metaphor beside its text, never in its place: rates, costs and limits are only in words. */
const PICTURES = { yield: "treasury-source", cost: "loan-cost", risk: "risk-collateral" } as const;

/** One of them, without a frame. It is asked for when it is about to be seen. */
function Vignette({ name, className }: { name: keyof typeof PICTURES; className: string }) {
  const { copy } = useCopy();
  return (
    // eslint-disable-next-line @next/next/no-img-element -- already in its final size and format
    <img src={`/landing/${PICTURES[name]}.webp`} alt={copy.enter.pictures[name]} width={900} height={600} loading="lazy" decoding="async" draggable={false} className={`reveal h-auto w-full select-none ${className}`} />
  );
}

/**
 * What a person asks once the steps are clear. First who pays the yield: one
 * statement with its figure, as large as a step. Then, side by side, what it
 * costs and what can go wrong, whole and in sight. `read` is the price that the server read.
 */
export function Questions({ read }: { read: PriceInfo | null }) {
  const { copy, locale } = useCopy();
  const { snapshot } = usePotosi();
  const t = copy.enter.questions;
  const price = snapshot?.price ?? read;
  const share = (bps: number) => formatShare(bps, locale);
  const { sellFeeBps, redeemFeeBps, redeemFromMinLtvBps, closeLtvBps } = LIVE_PARAMS;
  const delay = useCloseDelay();
  const answers = [
    { id: "cost", ...t.cost, figures: { sell: share(sellFeeBps), swap: share(redeemFeeBps) } },
    { id: "risk", ...t.risk, figures: { line: share(closeLtvBps), delay, swap: share(redeemFromMinLtvBps) } },
  ] as const;
  return (
    <section className="flex flex-col gap-[inherit]" data-testid="questions">
      <div className={`grid items-center gap-6 ${styles.yield}`}>
        <Vignette name="yield" className="" />
        <div className="flex flex-col gap-4 lg:gap-6" data-testid="question-yield">
          <h2 className={`font-serif font-semibold ${styles.statement}`}>
            <span className="text-positive" data-testid="enter-rate">
              {price ? fill(t.yield.rate, { rate: formatYearlyRate(price.accrual.ratePerDay, locale) }) : <Block className="inline-block h-[0.7em] w-[8em] max-w-full" />}
            </span>{" "}
            {t.yield.title}
          </h2>
          <p className="max-w-[460px] text-pretty text-lead leading-[1.5] text-muted lg:text-[21px]">{t.yield.text}</p>
        </div>
      </div>
      <div className="grid gap-[72px] lg:grid-cols-2 lg:gap-12">
        {answers.map(({ id, title, text, also, figures }) => (
          <div key={id} className="flex flex-col gap-5 lg:gap-7">
            <Vignette name={id} className="-translate-x-[4.3%] max-w-[260px] lg:max-w-[340px]" />
            <div className="flex flex-col gap-3" data-testid={`question-${id}`}>
              <h2 className="font-serif text-[26px] font-semibold leading-[1.15] lg:text-[32px]">{title}</h2>
              <p className="text-pretty text-lead leading-[1.5]">{fill(text, figures)}</p>
              <ul className="mt-1 flex flex-col gap-3 text-body leading-[1.5] text-muted *:text-pretty">
                {also.map((one) => (
                  <li key={one}>{fill(one, figures)}</li>
                ))}
              </ul>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** The end of the page: the same one action as at its top, beside the coin of the first view. */
export function Closing() {
  const { copy } = useCopy();
  const { account, mode } = usePotosi();
  const t = copy.enter;
  const entered = account !== null;
  return (
    <section className={styles.closing} data-testid="enter-end">
      <div className="flex w-full flex-col gap-6 max-lg:order-2 lg:gap-8">
        <h2 className={`font-serif font-semibold ${styles.statement}`}>{entered ? t.closing.back : t.closing.title}</h2>
        <div className="flex flex-col gap-2.5 lg:max-w-[360px]">
          <ButtonLink href={entered ? HOME : "/login"} look="primary" testId="enter-end-start">
            {entered ? t.resume : t.begin}
          </ButtonLink>
          {/* It is a loan of the test network. */}
          {capabilitiesOf(mode).tools ? (
            <ButtonLink href="/proof" look="outlined" testId="enter-proof">
              {t.proof}
            </ButtonLink>
          ) : null}
        </div>
      </div>
      <SilverCoin className="w-40 lg:w-[280px]" />
    </section>
  );
}
