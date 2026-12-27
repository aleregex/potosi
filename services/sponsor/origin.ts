/**
 * Scheme, host and port of a web origin, written the one way browsers write it,
 * or undefined for anything that is not one. An `Origin` header is whatever the
 * caller sends: `https://host/1` and `https://HOST:443` name the same origin and
 * must count as one.
 */
export function webOrigin(text: string): string | undefined {
  try {
    const url = new URL(text);
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : undefined;
  } catch {
    return undefined;
  }
}
