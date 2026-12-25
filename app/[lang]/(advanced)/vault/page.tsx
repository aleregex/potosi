import type { Metadata } from "next";
import { VaultScreen } from "@/app/vault/vault-screen";

export const metadata: Metadata = { title: "My vault" };

export default function VaultPage() {
  return <VaultScreen />;
}
