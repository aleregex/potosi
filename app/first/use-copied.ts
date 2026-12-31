"use client";

import { useEffect, useRef, useState } from "react";

/** Copies a text when asked, and says how it went. Where the browser refuses, what `whole` marks is left selected to copy by hand. */
export function useCopied<T extends HTMLElement>(text: string) {
  const whole = useRef<T>(null);
  const [state, setState] = useState<"ready" | "copied" | "byHand">("ready");

  useEffect(() => {
    if (state === "copied") {
      const timer = setTimeout(() => setState("ready"), 2_000);
      return () => clearTimeout(timer);
    }
    if (state === "byHand" && whole.current) window.getSelection()?.selectAllChildren(whole.current);
  }, [state]);

  async function copyIt() {
    try {
      // Missing outside a secure context, and refused by some browsers.
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setState("byHand");
    }
  }

  return { state, copyIt, whole };
}
