/**
 * An issue of a public repository and its comments, or a run of one of its
 * workflows, read through GitHub's REST
 * API with `fetch` alone and without a token, unless the caller hands one over.
 * GitHub answers 60 requests an hour to one address without one: over that it
 * sends 403 or 429, which here is no answer and never a verdict.
 * POTOSI_GITHUB_API_URL replaces the address of the API.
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
  /** Who they are to the repository, as GitHub says it: OWNER, COLLABORATOR, NONE… */
  association: string;
}

export interface Comment {
  url: string;
  login: string;
  /** ISO 8601. */
  createdAt: string;
  body: string;
}

const PUBLIC_API = "https://api.github.com";
const PER_PAGE = 100;

const apiUrl = () => (process.env.POTOSI_GITHUB_API_URL ?? PUBLIC_API).replace(/\/+$/, "");

function whenAgain(headers: Headers): string {
  const wait = headers.get("retry-after");
  if (wait !== null) return `; it asks to wait ${wait} seconds`;
  const reset = Number(headers.get("x-ratelimit-reset"));
  return headers.get("x-ratelimit-remaining") === "0" && reset > 0 ? `: its hourly limit is used up until ${new Date(reset * 1000).toISOString()}` : "";
}

/** One path of the API, or null when there is nothing there. A token goes to GitHub alone, never to an address that replaces it. */
async function ask<T>(path: string, token?: string): Promise<T | null> {
  const url = `${apiUrl()}${path}`;
  const host = new URL(url).host;
  const accept = { accept: "application/vnd.github+json" };
  const sent: Record<string, string> = token !== undefined && apiUrl() === PUBLIC_API ? { ...accept, authorization: `Bearer ${token}` } : accept;
  let status: number;
  let headers: Headers;
  let text: string;
  try {
    const response = await fetch(url, { headers: sent, signal: AbortSignal.timeout(TIMEOUT_MS) });
    ({ status, headers } = response);
    text = await response.text();
  } catch (error) {
    throw new NoAnswer(`${host}: ${((error as Error).cause as Error | undefined)?.message || (error as Error).message}`);
  }
  if (status === 404 || status === 410) return null;
  if (status !== 200) throw new NoAnswer(`${host} answered ${status}${whenAgain(headers)}`);
  return JSON.parse(text) as T;
}

/** null when the repository has no such issue: never opened, deleted, or a pull request. */
export async function readIssue(repository: string, number: number, token?: string): Promise<Issue | null> {
  interface Reply {
    html_url: string;
    user: { login: string } | null;
    created_at: string;
    body: string | null;
    author_association?: string;
    pull_request?: unknown;
  }
  const reply = await ask<Reply>(`/repos${new URL(repository).pathname}/issues/${number}`, token);
  // An issue moved to another repository is served from there.
  if (reply === null || reply.pull_request !== undefined || reply.html_url !== `${repository}/issues/${number}`) return null;
  return { url: reply.html_url, login: reply.user?.login ?? "", createdAt: reply.created_at, body: reply.body ?? "", association: reply.author_association ?? "" };
}

/** Every comment of an issue, by anybody, from the oldest. */
export async function readComments(repository: string, number: number, token?: string): Promise<Comment[]> {
  const comments: Comment[] = [];
  for (let page = 1; ; page += 1) {
    const found = await ask<{ html_url: string; user: { login: string } | null; created_at: string; body: string | null }[]>(
      `/repos${new URL(repository).pathname}/issues/${number}/comments?per_page=${PER_PAGE}&page=${page}`,
      token,
    );
    comments.push(...(found ?? []).map(({ html_url, user, created_at, body }) => ({ url: html_url, login: user?.login ?? "", createdAt: created_at, body: body ?? "" })));
    if (found === null || found.length < PER_PAGE) return comments;
  }
}

/** A run of a workflow, as GitHub describes it. */
export interface WorkflowRun {
  url: string;
  /** The workflow's file. */
  path: string;
  /** What started it: `schedule`, `workflow_dispatch`… */
  event: string;
  /** 1, or more when somebody ran it again by hand. */
  attempt: number;
  /** `completed` once it has ended. */
  status: string;
  /** ISO 8601. */
  startedAt: string;
  /** ISO 8601. The last change, which for a run that has ended is its end. */
  updatedAt: string;
}

/** null when the repository has no such run. */
export async function readRun(repository: string, id: string, token?: string): Promise<WorkflowRun | null> {
  interface Reply {
    html_url: string;
    path: string;
    event: string;
    run_attempt: number;
    status: string;
    run_started_at: string;
    updated_at: string;
  }
  const reply = await ask<Reply>(`/repos${new URL(repository).pathname}/actions/runs/${id}`, token);
  if (reply === null) return null;
  const { html_url: url, path, event, run_attempt: attempt, status, run_started_at: startedAt, updated_at: updatedAt } = reply;
  return { url, path, event, attempt, status, startedAt, updatedAt };
}
