"use client";

import { useEffect, useState } from "react";
import { useCopy } from "@/app/copy";
import { isAskedByPollar, wasAgreed } from "@/app/first/agreed";
import { BUTTON, BUTTON_SHAPE } from "@/app/first/button-look";
import { Shell, SheetHead } from "@/app/first/shell";
import { usePotosi } from "@/app/potosi-provider";
import type { PollarQuestion as Question } from "@/lib/potosi";

/**
 * What Pollar asks before it signs, where its settings say to ask, and always
 * before a passkey. Pollar signs nothing until somebody says yes. For the operation of
 * a Confirm step that yes is the press on it, right after its summary (app/first/agreed.ts).
 * Whatever else asks is asked here, in the app's own sheet, over what is open; closing it is a no.
 * What comes back signed is compared with what was asked in both cases (`signsTheSame` in lib/potosi/soroban/pollar.ts).
 */
export function PollarQuestion() {
  const { copy } = useCopy();
  const { pollar } = usePotosi();
  const [question, setQuestion] = useState<Question | null>(null);
  const onQuestion = pollar?.onQuestion;
  useEffect(
    () =>
      onQuestion?.((asked) => {
        if (isAskedByPollar()) return setQuestion(null);
        const agreed = asked !== null && wasAgreed();
        setQuestion(agreed ? null : asked);
        if (agreed) asked.yes();
      }),
    [onQuestion],
  );
  const t = copy.progress.confirm;
  return (
    <Shell open={question !== null} turn={undefined} label={t.title} testId="pollar-question" onClose={() => question?.no()}>
      {question === null ? null : (
        <div className="flex flex-col gap-6">
          <SheetHead>{t.title}</SheetHead>
          <div className="flex flex-col gap-2">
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
