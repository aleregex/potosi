import type { ReactNode } from "react";
import { Notice } from "@/app/ui/primitives";
import type { LoadedRecord } from "@/lib/potosi/break-it-record";

const REASONS: Record<NonNullable<LoadedRecord["problem"]>, string> = {
  missing: "No run has been recorded.",
  malformed: "The recorded run cannot be read.",
  "other-vault": "The recorded run was made against a different vault from the one this app uses.",
};

export function NoRecord({ problem, children }: { problem: NonNullable<LoadedRecord["problem"]>; children?: ReactNode }) {
  return (
    <Notice title="No recorded testnet run to show" testId="break-it-no-record">
      {REASONS[problem]} {children}
    </Notice>
  );
}
