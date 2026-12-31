"use client";

import { useCopy } from "@/app/copy";
import { Glyph, Next, type IconName } from "@/app/ui/icons";
import { HowStrip } from "./how-strip";
import { ButtonLink, Screen, Title } from "./parts";

/** One row of a list of ways: a drawing, what it does and what it is for. */
export function Choice({ icon, name, hint }: { icon: IconName; name: string; hint?: string }) {
  return (
    <>
      <Glyph name={icon} />
      <span className="min-w-0 flex-1 leading-[1.3]">
        {name}
        {hint === undefined ? null : <span className="block text-note font-normal text-muted">{hint}</span>}
      </span>
      <Next className="text-muted" />
    </>
  );
}

/** What Potosí is, in three steps. */
export function HowSheet() {
  const { copy } = useCopy();
  return (
    <Screen
      intro={<Title>{copy.account.strip.title}</Title>}
      actions={
        <ButtonLink href="/yield" look="plain" testId="how-yield">
          {copy.account.how}
          <Next />
        </ButtonLink>
      }
    >
      <HowStrip />
    </Screen>
  );
}
