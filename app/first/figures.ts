"use client";

import { useCopy } from "@/app/copy";
import { fill, type Locale } from "@/lib/i18n";
import { DAY, LIVE_PARAMS, SCALE, formatCount, formatExact, formatMoney } from "@/lib/potosi";

/** How the figures of a screen are written, always with their unit: bonds are counted in bonds and valued in dollars. */
export function useFigures() {
  const { copy, locale } = useCopy();
  const { bond, bonds } = copy.operations;
  const counted = (value: bigint, count: string) => fill(value === SCALE ? bond : bonds, { count });
  // Under a cent the digits that are left out would be all of it.
  const short = (value: bigint) => (value < CENT ? formatExact : formatCount)(value, locale);
  return {
    money: (value: bigint) => formatMoney(value, locale),
    /** An amount in a field and on the button that sends it: four decimals at most. What is sent is the amount itself. */
    typed: {
      dollars: (value: bigint) => `$${formatTyped(value, locale)}`,
      bonds: (value: bigint) => counted(value, formatTyped(value, locale)),
      usdc: (value: bigint) => `${formatTyped(value, locale)} ${copy.amount.usdc}`,
    },
    /** An amount that moved, with no digit left out: "$300", "$0,0000001". */
    exactMoney: (value: bigint) => `$${formatExact(value, locale)}`,
    /** An amount that moved, as the rest of the screen writes them: "$300", "$244,12". */
    shortMoney: (value: bigint) => `$${short(value)}`,
    /** What one bond is worth. */
    fineMoney: (value: bigint) => formatMoney(value, locale, FINE),
    /** The test USDC of the desk, with no digit left out. */
    usdc: (value: bigint) => `${formatExact(value, locale)} ${copy.amount.usdc}`,
    shortUsdc: (value: bigint) => `${short(value)} ${copy.amount.usdc}`,
    shortBonds: (value: bigint) => counted(value, short(value)),
    /** The same with no unit, where the words before it say what is counted. */
    count: (value: bigint) => formatCount(value, locale),
    bonds: (value: bigint) => counted(value, formatCount(value, locale)),
    exactBonds: (value: bigint) => counted(value, formatExact(value, locale)),
  };
}

/** How long a debt has to stay over the line before bonds can be used, as the live contracts have it: "un día entero". */
export function useCloseDelay(): string {
  const { copy } = useCopy();
  const { one, many } = copy.common.wholeDays;
  const days = Math.ceil(LIVE_PARAMS.closeDelaySecs / DAY);
  return days === 1 ? one : fill(many, { count: days });
}

/** What a day changes is far under a cent, so one bond is written with two decimals more. */
export const FINE = 4;

/** An amount as a field writes it, cut to four decimals: seven do not fit on a phone. Under that, all its digits, or it would read as nothing. */
export const formatTyped = (value: bigint, locale: Locale) => formatExact(value < TYPED ? value : value - (value % TYPED), locale);
const TYPED = SCALE / 10n ** BigInt(FINE);

/** Under a cent a figure of money is not one that the screens show. */
export const CENT = SCALE / 100n;
