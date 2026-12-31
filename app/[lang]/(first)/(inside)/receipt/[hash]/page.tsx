import { Suspense } from "react";
import { ReceiptScreen } from "@/app/first/receipt-screen";
import { pageTitle } from "@/lib/i18n/load";

export const generateMetadata = pageTitle("receipt");

export default function Page({ params }: PageProps<"/[lang]/receipt/[hash]">) {
  return (
    <Suspense>
      <ReceiptScreen params={params} />
    </Suspense>
  );
}
