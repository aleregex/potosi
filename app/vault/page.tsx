import type { Metadata } from "next";
import { VaultScreen } from "./vault-screen";

export const metadata: Metadata = { title: "My vault" };

export default function VaultPage() {
  return <VaultScreen />;
}
