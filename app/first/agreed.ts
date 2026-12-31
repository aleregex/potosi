/**
 * What the person agreed to with the press on the Confirm step, which has just
 * shown it: so many signatures of that one operation, while it runs. Pollar
 * asks for a yes before it signs (app/ui/pollar-question.tsx), and this answers
 * it. Anything else that asks has no yes here, and is put to the person.
 */
let left = 0;

/** At the press, for each of its signatures. */
export const agree = (signatures: number): void => {
  left = signatures;
};

/** The operation ended: what it did not use is worth nothing. */
export const agreementEnds = (): void => {
  left = 0;
};

/** Whether the signature that is asked now is one of those. It counts once. */
export function wasAgreed(): boolean {
  if (left === 0) return false;
  left -= 1;
  return true;
}
