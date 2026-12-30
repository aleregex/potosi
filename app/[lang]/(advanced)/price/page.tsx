import type { Metadata } from "next";
import { connection } from "next/server";
import { cachedPrice } from "@/app/first/price";
import { PriceNote } from "@/app/price/price-note";
import { PriceScreen } from "@/app/price/price-screen";
import { resolveMode } from "@/lib/potosi/config";

export const metadata: Metadata = { title: "Price" };

/**
 * Written in the language of its address, so no shell of it can be shared by the links to its two languages.
 * It may block: it is made when it is asked for, so that the reading it dates is not the one of the build.
 */
export const instant = false;

export default async function PricePage() {
  // Not built ahead: the host may serve a page made ahead long after its cache life, to whoever comes first.
  await connection();
  return (
    <>
      <PriceScreen />
      <PriceNote price={await cachedPrice()} simulated={resolveMode() !== "testnet"} />
    </>
  );
}
