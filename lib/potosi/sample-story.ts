/**
 * The guided story as a fixed set of sample numbers, for the picture on the
 * landing page. It follows the same amounts and rules and talks to no client.
 */
import type { PriceInfo } from "./client";
import { INITIAL_NAV } from "./mock/world";
import { DEFAULT_PARAMS, HOUR } from "./params";
import { maxLtvBps, minCollateral } from "./pricing";
import { STORY_BONDS, STORY_MINT, STORY_OPENING, STORY_PAYMENT, type Money } from "./story";

export interface SampleFrame {
  money: Money;
  price: Pick<PriceInfo, "mintPrice" | "maxLtvBps">;
}

/** How old the official price is on the story's Sunday. */
const SUNDAY_AGE = 42 * HOUR;

/** The money before the first step and after each of the five. */
export function sampleStory(): SampleFrame[] {
  const friday = { mintPrice: INITIAL_NAV, maxLtvBps: maxLtvBps(0, DEFAULT_PARAMS) };
  const sunday = { mintPrice: INITIAL_NAV, maxLtvBps: maxLtvBps(SUNDAY_AGE, DEFAULT_PARAMS) };
  const locked: Money = { ...STORY_OPENING, bond: 0n, collateral: STORY_BONDS };
  const minted: Money = { ...locked, ptsi: STORY_MINT, debt: STORY_MINT };
  const paid: Money = { ...minted, debt: STORY_MINT + STORY_PAYMENT, paidOut: STORY_PAYMENT };
  const kept = minCollateral(STORY_PAYMENT, sunday.mintPrice, sunday.maxLtvBps);
  const returned: Money = { ...paid, ptsi: 0n, debt: STORY_PAYMENT, collateral: kept, bond: STORY_BONDS - kept };
  return [
    { money: STORY_OPENING, price: friday },
    { money: locked, price: friday },
    { money: minted, price: friday },
    { money: minted, price: sunday },
    { money: paid, price: sunday },
    { money: returned, price: sunday },
  ];
}
