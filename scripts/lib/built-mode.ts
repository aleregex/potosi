/**
 * Which mode a running app was built in. The mode is written into the code by
 * the build, so the environment of whoever starts or visits the app says
 * nothing about it: an old `.next`, a server left over on the same port or a
 * local `.env` gave tests and pictures of the wrong one.
 */
export type BuiltMode = "mock" | "testnet";

/** The mode in the `<html>` tag of a page, which app/[lang]/layout.tsx puts there. null when the page has none. */
export const modeIn = (html: string): BuiltMode | null => (/<html[^>]*\sdata-potosi-mode="(mock|testnet)"/.exec(html)?.[1] as BuiltMode | undefined) ?? null;

/** Fails unless the app at `url` was built in `mode`. */
export async function requireMode(url: string, mode: BuiltMode): Promise<void> {
  const built = modeIn(await (await fetch(url)).text());
  if (built === mode) return;
  throw new Error(`the app at ${url} was built in ${built ?? "an unknown"} mode, not in ${mode} mode: stop it, build again with NEXT_PUBLIC_POTOSI_MODE=${mode} and start that build`);
}
