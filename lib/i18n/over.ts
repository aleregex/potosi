/** Some sentences of a language in the place of others. Apart from the sentences themselves, which only the server has. */
import type { Copy } from ".";

type Over<T> = T extends string ? string : T extends readonly unknown[] ? T : { [K in keyof T]?: Over<T[K]> };
export type CopyOver = Over<Copy>;

/** The sentences of a language with others over them. A list is replaced whole. */
export function withOver<T>(copy: T, over: Over<T> | undefined): T {
  if (over === undefined) return copy;
  if (typeof copy !== "object" || copy === null || Array.isArray(copy)) return over as T;
  const merged = { ...copy } as Record<string, unknown>;
  for (const [key, value] of Object.entries(over)) merged[key] = withOver(merged[key], value as never);
  return merged as T;
}
