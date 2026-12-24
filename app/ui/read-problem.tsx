"use client";

import type { ReactNode } from "react";
import { usePotosi } from "@/app/potosi-provider";
import { Button, Notice, Skeleton } from "./primitives";

/** Shown above every screen while the numbers on it cannot be refreshed. */
export function ReadProblem() {
  const { readProblem, snapshot, refresh } = usePotosi();
  if (readProblem === null) return null;
  return (
    <div className="mx-auto w-full max-w-[1168px] px-4 pt-4 lg:px-6">
      <Notice tone="warning" title="Could not read the network" testId="read-problem">
        <p>
          {readProblem}
          {snapshot === null ? null : " The numbers below are from the last time it answered."}
        </p>
        <Button variant="secondary" className="mt-2" onClick={refresh} data-testid="read-retry">
          Try again
        </Button>
      </Notice>
    </div>
  );
}

/** Placeholder of a screen that has nothing to show yet. Steps aside when the reading failed. */
export function Loading({ children }: { children: ReactNode }) {
  const { readProblem } = usePotosi();
  if (readProblem !== null) return <p className="text-sm text-muted">Nothing to show until the network answers.</p>;
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted" role="status">
        {children}
      </p>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((tile) => (
          <Skeleton key={tile} className="h-20" />
        ))}
      </div>
      <Skeleton className="h-48" />
    </div>
  );
}
