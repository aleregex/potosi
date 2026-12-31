import { LoanScreen } from "@/app/first/loan-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("loan");

export default function Page() {
  return <LoanScreen />;
}
