"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Copy, Locale } from "@/lib/i18n";

interface CopyValue {
  locale: Locale;
  copy: Copy;
}

const CopyContext = createContext<CopyValue | null>(null);

/** Hands one language's texts to the client: only that language is sent to the browser. */
export function CopyProvider({ locale, copy, children }: CopyValue & { children: ReactNode }) {
  return <CopyContext.Provider value={{ locale, copy }}>{children}</CopyContext.Provider>;
}

export function useCopy(): CopyValue {
  const value = useContext(CopyContext);
  if (value === null) throw new Error("useCopy must be used inside CopyProvider");
  return value;
}
