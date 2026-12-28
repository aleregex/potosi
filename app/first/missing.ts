import { missingFor, offeredToWithdraw, type AccountAction, type Missing } from "@/lib/potosi";
import type { Visit } from "./use-statement";

/** What each action lacks now, from everything that was read about the account. */
export const missingOf = ({ statement, account }: Visit): Record<AccountAction, Missing | null> =>
  missingFor(statement, account.position.state, offeredToWithdraw(account.withdrawable, statement.owed));
