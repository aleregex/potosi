"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Copy, Locale } from "@/lib/i18n";
import { withOver, type CopyOver } from "@/lib/i18n/over";
import { useActiveMode } from "./use-network";

interface CopyValue {
  locale: Locale;
  copy: Copy;
}

const CopyContext = createContext<CopyValue | null>(null);

/** Hands one language's texts to the client: only that language is sent to the browser. `mainnet` is what it says otherwise while mainnet is on screen. */
export function CopyProvider({ locale, copy, mainnet, children }: CopyValue & { mainnet?: CopyOver; children: ReactNode }) {
  const real = useActiveMode() === "mainnet";
  const value = useMemo(() => ({ locale, copy: real ? withOver<Copy>(copy, mainnet) : copy }), [locale, copy, mainnet, real]);
  return <CopyContext.Provider value={value}>{children}</CopyContext.Provider>;
}

export function useCopy(): CopyValue {
  const value = useContext(CopyContext);
  if (value === null) throw new Error("useCopy must be used inside CopyProvider");
  return value;
}
