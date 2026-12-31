"use client";

import { useEffect, useRef, useState } from "react";
import { useCopy } from "@/app/copy";
import { fill } from "@/lib/i18n";
import { newIssueUrl } from "@/lib/tester-issue";
import { repository } from "@/package.json";
import { BUTTON, BUTTON_SHAPE } from "./action-button";

const ACTION = "min-h-11 w-fit pr-4 text-left text-ink underline underline-offset-2 hover:text-positive";

/**
 * A quiet line for whoever is not the author: a page of GitHub with the issue
 * already written, or a ready sentence with their account, to send by their own
 * means. It only opens that page, or writes to the clipboard, when asked.
 * Nothing is sent and nothing is kept. At the end of the way through, where a
 * tester is asked to do it, the page of GitHub is a button.
 */
export function TellAuthor({ account, button = false }: { account: string; button?: boolean }) {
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
    <section data-testid="tell-author" className="mt-2 flex flex-col gap-1.5 border-t border-line pt-3 text-note leading-[1.45] text-muted">
      <p>{t.ask}</p>
      <a href={newIssueUrl(repository, { ...t.issue, account })} target="_blank" rel="noopener noreferrer" data-testid="tell-github" className={button ? `my-1 ${BUTTON_SHAPE} ${BUTTON.outlined}` : `inline-flex items-center ${ACTION}`}>
        {t.github}
      </a>
      <p ref={sentence} data-testid="tell-sentence" className="select-text">
        {before}
        <span className="code break-all text-ink">{account}</span>
        {after}
      </p>
      <button type="button" onClick={() => void press()} data-testid="tell-copy" className={ACTION}>
        <span aria-live="polite">{state === "copied" ? t.copied : t.copy}</span>
      </button>
      {state === "byHand" ? <p role="status">{t.byHand}</p> : null}
      <p>{t.note}</p>
    </section>
  );
}
