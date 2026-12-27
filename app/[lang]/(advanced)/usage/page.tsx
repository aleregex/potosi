import type { Metadata } from "next";
import Link from "next/link";
import { TEXT_LINK } from "@/app/ui/primitives";
import { ServerNote } from "@/app/ui/server-note";
import { UsageScreen } from "@/app/usage/usage-screen";

export const metadata: Metadata = { title: "Usage" };

export default function Page() {
  return (
    <>
      <UsageScreen />
      <ServerNote>
        <p>
          This page shows what the vault holds now and what happened in it lately: bonds locked, dollars in circulation,
          sales, swaps and the list of operations. The figures are read by your browser.{" "}
          <Link className={TEXT_LINK} href="/accounts">
            How many accounts used the vault, whose they are and how many loans were given back, as a page of text
          </Link>
          .
        </p>
      </ServerNote>
    </>
  );
}
