"use client";

import { useCopy } from "@/app/copy";
import { ButtonLink, Screen, Title } from "@/app/first/parts";

export default function NotFound() {
  const { copy } = useCopy();
  return (
    <Screen
      intro={<Title>{copy.common.notFound}</Title>}
      actions={
        <ButtonLink href="/" look="primary">
          {copy.common.goHome}
        </ButtonLink>
      }
    />
  );
}
