"use client";

import { useLayoutEffect, useRef } from "react";
import { useCopy } from "@/app/copy";
import { Lead, Title } from "@/app/first/parts";
import { StepBack } from "@/app/first/shell";
import { useGo, useInSheet } from "@/app/first/sheet";

export type Side = "buy" | "sell";

/**
 * The top of each step. In a sheet it is the sheet's own, whose way back leads
 * to the step before, and from the first one to the choice between an address
 * and a bank. On /cash, which has a title, it is only the way back and the name of the step.
 */
export function Head({ side, title, lead = false, onBack }: { side: Side; title?: string; lead?: boolean; onBack?: () => void }) {
  const { copy } = useCopy();
  const go = useGo();
  const action = side === "buy" ? "receive" : "send";
  const { name, hint } = copy.cash.ways[action].local;
  const inSheet = useInSheet() !== null;
  const top = useRef<HTMLSpanElement>(null);
  // Each step starts at its top: a last look that opened halfway down would hide the amount.
  useLayoutEffect(() => {
    if (inSheet) top.current?.closest(".sheet-body")?.scrollTo?.(0, 0);
    else top.current?.parentElement?.scrollIntoView?.({ block: "nearest" });
  }, [inSheet, title]);
  if (inSheet) {
    return (
      <>
        <span ref={top} hidden />
        <Title onBack={onBack ?? (() => go(`/${action}`))}>{title ?? name}</Title>
        {lead ? <Lead>{hint}</Lead> : null}
      </>
    );
  }
  if (title === undefined) return null;
  return (
    <div className="flex items-center gap-1">
      <span ref={top} hidden />
      {onBack === undefined ? null : <StepBack onBack={onBack} />}
      <h3 className="min-w-0 text-lead font-semibold">{title}</h3>
    </div>
  );
}
