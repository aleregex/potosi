/**
 * The figures of README.md about saving and borrowing outside Potosí, from
 * docs/evidence/local-rates.json, and what USTRY earned, from two of its
 * recorded official values. Nothing here asks the network.
 */
import { longDate } from "./readme.ts";

export const LOCAL_RATES = "docs/evidence/local-rates.json";
const DAY = 86_400_000;

export interface LocalRates {
  bolivia_fx: { value: number; to: string };
  bolivia_street: { start: { value: number }; end: { value: number } };
  brazil: { value: number };
  pay_later: { overduePercentPerDay: number };
}

/** An official value of the bond, in dollars, and when it held. */
export interface OfficialValue {
  value: string;
  at: string;
}

/** Percent a year between two official values, over the real time between them and without compounding. */
export function yearlyPercent(from: OfficialValue, to: OfficialValue): number {
  const days = (Date.parse(to.at) - Date.parse(from.at)) / DAY;
  if (!(days >= 30)) throw new Error("the two official values of the bond are less than 30 days apart");
  return (Number(to.value) / Number(from.value) - 1) * (365 / days) * 100;
}

export function localRateFigures(rates: LocalRates, from: OfficialValue, to: OfficialValue): Record<string, string> {
  const { bolivia_fx: official, bolivia_street: street, brazil, pay_later: payLater } = rates;
  return {
    "bolivia-fx": `${official.value.toFixed(1)}%`,
    "bolivia-fx-date": longDate(official.to),
    // What one boliviano buys at the end, against what it bought at the start.
    "bolivia-street": `${Math.round((1 - street.start.value / street.end.value) * 100)}%`,
    "brazil-rate": `${Math.round(brazil.value)}%`,
    "ustry-yield": `${Math.round(yearlyPercent(from, to))}%`,
    "pay-later-interest": `${payLater.overduePercentPerDay}%`,
  };
}
