import { useState } from "react";
import type { PotosiClient } from "@/lib/potosi";

type Props = { client: PotosiClient; to: string; bonds: bigint; dollars: bigint };

/** Locks the holder's bonds and pays with dollars issued against them. */
export function SpendWithoutSelling({ client, to, bonds, dollars }: Props) {
  const [paid, setPaid] = useState("");
  async function spend() {
    await client.deposit(client.signer, bonds);
    const { hash } = await client.pay(client.signer, to, dollars);
    setPaid(hash);
  }
  return <button onClick={spend}>{paid ? `Paid: ${paid}` : "Spend without selling"}</button>;
}
