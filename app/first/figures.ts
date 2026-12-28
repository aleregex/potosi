"use client";

import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { SCALE, formatCount, formatExact, formatMoney } from "@/lib/potosi";

/** How the figures of a screen are written, always with their unit: bonds are counted in bonds and valued in dollars. */
export function useFigures() {
  const { copy, locale } = useCopy();
  const { bond, bonds } = copy.operations;
  const counted = (value: bigint, count: string) => fill(value === SCALE ? bond : bonds, { count });
  return {
    money: (value: bigint) => formatMoney(value, locale),
    /** An amount that moves, with no digit left out: "$300", "$0,0000001". */
    exactMoney: (value: bigint) => `$${formatExact(value, locale)}`,
    bonds: (value: bigint) => counted(value, formatCount(value, locale)),
    exactBonds: (value: bigint) => counted(value, formatExact(value, locale)),
  };
}

/** Under a cent a figure of money is not one that the screens show. */
export const CENT = SCALE / 100n;
