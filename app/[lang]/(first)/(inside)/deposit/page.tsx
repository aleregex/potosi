import { MoveScreen } from "@/app/first/move-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("deposit");

export default function Page() {
  return <MoveScreen kind="deposit" />;
}
