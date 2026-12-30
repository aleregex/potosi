/**
 * An issue of a public repository, read through GitHub's REST API with `fetch`
 * alone and without a token. GitHub answers 60 such requests an hour to one
 * address: over that it sends 403 or 429, which here is no answer and never a
 * verdict. POTOSI_GITHUB_API_URL replaces the address of the API.
 */
import { NoAnswer } from "./claims.ts";

const TIMEOUT_MS = 10_000;

export interface Issue {
  /** Its page on GitHub. */
  url: string;
  /** The GitHub user name of whoever opened it. */
  login: string;
  /** ISO 8601. */
  createdAt: string;
  body: string;
}

const apiUrl = () => (process.env.POTOSI_GITHUB_API_URL ?? "https://api.github.com").replace(/\/+$/, "");

function whenAgain(headers: Headers): string {
  const wait = headers.get("retry-after");
  if (wait !== null) return `; it asks to wait ${wait} seconds`;
  const reset = Number(headers.get("x-ratelimit-reset"));
  return headers.get("x-ratelimit-remaining") === "0" && reset > 0 ? `: its hourly limit is used up until ${new Date(reset * 1000).toISOString()}` : "";
}

/** null when the repository has no such issue: never opened, deleted, or a pull request. */
export async function readIssue(repository: string, number: number): Promise<Issue | null> {
  const url = `${apiUrl()}/repos${new URL(repository).pathname}/issues/${number}`;
  const host = new URL(url).host;
  let status: number;
  let headers: Headers;
  let text: string;
  try {
    const response = await fetch(url, { headers: { accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    ({ status, headers } = response);
    text = await response.text();
  } catch (error) {
    throw new NoAnswer(`${host}: ${((error as Error).cause as Error | undefined)?.message || (error as Error).message}`);
  }
  if (status === 404 || status === 410) return null;
  if (status !== 200) throw new NoAnswer(`${host} answered ${status}${whenAgain(headers)}`);
  const reply = JSON.parse(text) as { html_url: string; user: { login: string } | null; created_at: string; body: string | null; pull_request?: unknown };
  // An issue moved to another repository is served from there.
  if (reply.pull_request !== undefined || reply.html_url !== `${repository}/issues/${number}`) return null;
  return { url: reply.html_url, login: reply.user?.login ?? "", createdAt: reply.created_at, body: reply.body ?? "" };
}
