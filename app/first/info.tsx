"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { Glyph } from "@/app/ui/icons";
import { fill } from "@/lib/i18n";

/**
 * What explains a figure, behind one small button beside it. The words are
 * always in the page. Without scripts the button opens and closes them; with
 * them so do Escape and a press outside.
 */
export function Info({ about, children, testId }: { about: string; children: ReactNode; testId?: string }) {
  const { copy } = useCopy();
  const box = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !box.current?.open) return;
      box.current.open = false;
      box.current.querySelector("summary")?.focus();
    };
    const onPress = (event: PointerEvent) => {
      if (box.current?.open && !box.current.contains(event.target as Node)) box.current.open = false;
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPress);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPress);
    };
  }, []);

  return (
    <details ref={box} data-testid={testId} className="group/info relative -my-3 -mr-3 shrink-0">
      <summary aria-label={fill(copy.common.info, { what: about })} className="grid size-11 list-none place-items-center text-muted hover:text-ink group-open/info:text-ink [&::-webkit-details-marker]:hidden">
        <Glyph name="how" className="size-[18px]" />
      </summary>
      <div className="absolute right-3 top-[calc(100%-4px)] z-30 flex w-[min(300px,calc(100vw-72px))] flex-col gap-2.5 border border-edge bg-surface p-4 text-left text-small font-normal leading-[1.45] text-ink">{children}</div>
    </details>
  );
}
