/**
 * The issue by which a visitor says on GitHub that an account is theirs: the
 * address that opens it already written, and how it is read back. Pure.
 */

/** Opens the first line of the issue, in every language: `pnpm testers:add` looks for it. */
const ACCOUNT_LINE = /^[ \t]*Account:[ \t]*(\S+)[ \t]*$/gm;

export const issueBody = (account: string, agreement: string) => `Account: ${account}\n\n${agreement}\n`;

/**
 * GitHub's page for a new issue, filled in through its documented `title` and
 * `body`. Without `labels`: GitHub answers 404 to whoever may not set them,
 * which is every visitor.
 */
export function newIssueUrl(repository: string, { title, account, agreement }: { title: string; account: string; agreement: string }): string {
  return `${repository}/issues/new?${new URLSearchParams({ title, body: issueBody(account, agreement) })}`;
}

/** What the `Account:` lines of an issue name, each once. */
export const accountsNamed = (body: string): string[] => [...new Set([...body.replaceAll("\r", "").matchAll(ACCOUNT_LINE)].map(([, account]) => account))];
