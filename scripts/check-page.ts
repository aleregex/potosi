/**
 * Checks that a public web page answers and says what we quote from it.
 *
 * Usage: node scripts/check-page.ts <https URL> <phrase>...
 *
 * Tags and extra spaces are ignored when looking for a phrase. Exit status: 0
 * when the page holds every phrase, 1 when it does not, 2 on an error.
 */
const [url, ...phrases] = process.argv.slice(2);

const plain = (html: string) =>
  html
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, " ")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, " ");

async function load(): Promise<string> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`answered ${response.status}`);
      return plain(await response.text());
    } catch (error) {
      if (attempt === 2) throw error;
    }
  }
}

try {
  if (!url?.startsWith("https://") || phrases.length === 0) throw new Error("usage: check-page.ts <https URL> <phrase>...");
  const text = await load();
  for (const phrase of phrases) {
    const found = text.includes(phrase);
    console.log(`${found ? "found" : "MISSING"}: ${phrase}`);
    if (!found) process.exitCode = 1;
  }
} catch (error) {
  console.error(`${url}: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
}

export {};
