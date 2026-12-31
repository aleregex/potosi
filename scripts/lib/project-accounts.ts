/** Every account known to be the project's: those listed by hand and those that a recorded transaction ties to it. */
import { oursOf, type AccountsRecord } from "../../lib/potosi/accounts.ts";
import { read } from "./readme-pages.ts";

export function projectAccounts(): Set<string> {
  const { decided } = JSON.parse(read("docs/evidence/accounts.json")) as AccountsRecord;
  return oursOf(JSON.parse(read("docs/evidence/our-accounts.json")) as { address: string }[], decided);
}
