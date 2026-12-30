import { EnterScreen } from "@/app/first/enter-screen";
import { cachedPrice } from "@/app/first/price";

/**
 * The first screen is written in the language of its address, so no shell of it can be shared by the links to
 * its two languages. It may block: the price it shows is cached, and the page is built ahead for each language.
 */
export const instant = false;

export default async function Page() {
  return <EnterScreen price={await cachedPrice()} />;
}
