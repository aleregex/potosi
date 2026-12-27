/**
 * What went wrong, in words, whatever was thrown. The Stellar SDK throws the
 * RPC's own error, a plain object with a code and a message, and `fetch` hides
 * the reason in `cause`.
 */
export function reasonOf(error: unknown): string {
  if (typeof error !== "object" || error === null) return String(error);
  const { message, code, cause } = error as { message?: unknown; code?: unknown; cause?: unknown };
  const said = typeof message === "string" && message !== "" ? message : JSON.stringify(error);
  const numbered = !(error instanceof Error) && code !== undefined && said === message ? `${said} (code ${String(code)})` : said;
  return cause === undefined || cause === null ? numbered : `${numbered}: ${reasonOf(cause)}`;
}
