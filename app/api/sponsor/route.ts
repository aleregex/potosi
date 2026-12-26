/** The fee sponsor of passkey accounts, inside the app. See services/sponsor/in-app.ts. */
import { answerInApp } from "@/services/sponsor/in-app";

/** A sponsored call is answered once it is in a ledger. */
export const maxDuration = 60;

export function POST(request: Request): Promise<Response> {
  return answerInApp(request, "/");
}

/** Only asked by a page of another origin, which has to be listed. */
export function OPTIONS(request: Request): Promise<Response> {
  return answerInApp(request, "/");
}
