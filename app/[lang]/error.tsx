"use client";

import { useCopy } from "@/app/copy";
import { BUTTON, BUTTON_SHAPE } from "@/app/first/action-button";
import { Screen, Title } from "@/app/first/parts";

export default function ErrorPage({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const { copy } = useCopy();
  return (
    <Screen
      actions={
        <button type="button" onClick={retry} className={`${BUTTON_SHAPE} ${BUTTON.primary}`}>
          {copy.common.retry}
        </button>
      }
    >
      <Title>{copy.common.broken}</Title>
    </Screen>
  );
}
