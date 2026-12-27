"use client";

import { useEffect, useRef, useState } from "react";
import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";

/**
 * A quiet line for whoever is not the author: a ready sentence with their
 * account, to send by their own means. It only writes to the clipboard when
 * asked. Nothing is sent and nothing is kept.
 */
export function TellAuthor({ account }: { account: string }) {
  const { copy } = useCopy();
  const t = copy.free.tell;
  const sentence = useRef<HTMLParagraphElement>(null);
  const [state, setState] = useState<"ready" | "copied" | "byHand">("ready");
  const [before, after] = t.sentence.split("{account}");

  useEffect(() => {
    if (state !== "copied") return;
    const timer = setTimeout(() => setState("ready"), 2_000);
    return () => clearTimeout(timer);
  }, [state]);

  async function press() {
    try {
      // Missing outside a secure context, and refused by some browsers.
      await navigator.clipboard.writeText(fill(t.sentence, { account }));
      setState("copied");
    } catch {
      if (sentence.current) window.getSelection()?.selectAllChildren(sentence.current);
      setState("byHand");
    }
  }

  return (
    <section data-testid="tell-author" className="mt-2 flex flex-col gap-1.5 border-t border-line pt-3 text-[13px] leading-[1.45] text-muted">
      <p>{t.ask}</p>
      <p ref={sentence} data-testid="tell-sentence" className="select-text">
        {before}
        <span className="code break-all text-ink">{account}</span>
        {after}
      </p>
      <button type="button" onClick={() => void press()} data-testid="tell-copy" className="min-h-11 w-fit pr-4 text-left text-ink underline underline-offset-2 hover:text-positive">
        <span aria-live="polite">{state === "copied" ? t.copied : t.copy}</span>
      </button>
      {state === "byHand" ? <p role="status">{t.byHand}</p> : null}
      <p>{t.note}</p>
    </section>
  );
}
