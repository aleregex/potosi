"use client";

import dynamic from "next/dynamic";
import { Notice, PageHeader } from "@/app/ui/primitives";

/** Pollar's client reads the browser's storage and keys as it starts, so it is never rendered on the server. */
const PollarCheck = dynamic(() => import("./pollar-check"), { ssr: false, loading: () => <p>Loading Pollar…</p> });

export function PollarPage({ apiKey = process.env.NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY ?? "" }: { apiKey?: string }) {
  return (
    <main className="mx-auto max-w-[1000px] space-y-6 p-4 lg:p-10">
      <PageHeader title="Pollar check" lead="Development only. Can a testnet wallet signed in through Pollar, with Google, an own wallet or a passkey, sign a call to the contracts of this app?" />
      {apiKey === "" ? (
        <Notice tone="warning" title="The Pollar key is missing" testId="pollar-key-missing">
          Set NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY in .env and start pnpm dev again.
        </Notice>
      ) : !apiKey.startsWith("pub_testnet_") ? (
        <Notice tone="warning" title="This is not a testnet publishable key" testId="pollar-key-wrong">
          NEXT_PUBLIC_POLLAR_PUBLISHABLE_KEY has to start with pub_testnet_. No other key is used here, and a secret key must never be in a NEXT_PUBLIC_ setting.
        </Notice>
      ) : (
        <PollarCheck apiKey={apiKey} />
      )}
    </main>
  );
}
