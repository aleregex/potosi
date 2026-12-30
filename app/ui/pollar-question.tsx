"use client";

import { useEffect, useState } from "react";
import { useCopy } from "@/app/copy";
import { BUTTON, BUTTON_SHAPE } from "@/app/first/button-look";
import { Shell } from "@/app/first/shell";
import { usePotosi } from "@/app/potosi-provider";
import type { PollarQuestion as Question } from "@/lib/potosi";

/**
 * What Pollar asks before it signs, where its settings say to ask, and always
 * before a passkey. In the app's own dialog, over whatever is open. Closing it is a no.
 */
export function PollarQuestion() {
  const { copy } = useCopy();
  const { pollar } = usePotosi();
  const [question, setQuestion] = useState<Question | null>(null);
  const onQuestion = pollar?.onQuestion;
  useEffect(() => onQuestion?.(setQuestion), [onQuestion]);
  const t = copy.progress.confirm;
  return (
    <Shell open={question !== null} turn={undefined} label={t.title} testId="pollar-question" onClose={() => question?.no()}>
      {question === null ? null : (
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            <h2 className="pr-11 font-serif text-title font-semibold leading-[1.15]">{t.title}</h2>
            <p className="text-pretty text-body leading-[1.45] text-muted">{t.text}</p>
            {question.passkey ? <p className="text-body font-medium leading-[1.45]">{t.passkey}</p> : null}
          </div>
          <div className="flex flex-col gap-2.5">
            <button type="button" data-testid="pollar-question-yes" className={`${BUTTON_SHAPE} ${BUTTON.primary}`} onClick={() => question.yes()}>
              {t.yes}
            </button>
            <button type="button" data-testid="pollar-question-no" className={`${BUTTON_SHAPE} ${BUTTON.outlined}`} onClick={() => question.no()}>
              {t.no}
            </button>
          </div>
        </div>
      )}
    </Shell>
  );
}
