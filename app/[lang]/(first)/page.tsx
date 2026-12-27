import { EnterScreen } from "@/app/first/enter-screen";
import { cachedPrice } from "@/app/first/price";

export default async function Page() {
  return <EnterScreen price={await cachedPrice()} />;
}
