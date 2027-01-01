/** An index of the pages that have their facts in the HTML itself, for programs that run no scripts. */
import { repository } from "@/package.json";

/** Each one is requested, and its text checked, by tests/e2e/plain-fetch.spec.ts. */
const PAGES: ReadonlyArray<[path: string, holds: string]> = [
  ["/", "What Potosí is, the path that one wallet walked on Stellar mainnet with a link to each transaction, how it works, what the bonds earn, what it costs and what can go wrong."],
  ["/proof", "The run on Stellar mainnet with real money, each step with its transaction, its contracts and what it does not show; then the last complete loan on Stellar testnet with a link to each transaction, two refused attempts that the network stored as failed, the contracts and the repository."],
  ["/accounts", "How many accounts used the contract, which are the project's own, which cannot be told apart, and what was counted."],
  ["/break-it", "Six attacks. The HTML has the last recorded run with its date and transactions; running them again needs a browser."],
  ["/how-it-works", "The idea in three steps, and the size of the market with its date and source."],
  ["/price", "The figures the price contract gave when the server read it."],
  ["/about", "Where the name comes from."],
  ["/builders", "The three calls that a wallet or an app needs, and the contracts they go to."],
];

const NEED_A_BROWSER = ["/start", "/bonds", "/loan", "/account", "/movements", "/settings", "/yield", "/deposit", "/withdraw", "/get", "/give-back", "/vault", "/agent", "/pay", "/sell", "/redeem", "/lend", "/bridge", "/evidence", "/usage", "/demo"];

const TEXT = `# Potosí

> Save in US Treasuries, spend in your local money, without selling: digital dollars (PTSI) against tokenized Treasury bonds on Stellar, with no interest. The contracts are on mainnet, capped and unaudited, where only small amounts of the author's own money are recorded. The site opens on the test network, where the bonds and the dollars are test tokens and have no value.

Every page exists in Spanish, in English and in Portuguese. \`/es\`, \`/en\` and \`/pt\` before a path name the language, for example [/es/proof](/es/proof) and [/en/proof](/en/proof). The pages under Advanced are in English only.

## Pages whose text is in the HTML

${PAGES.map(([path, holds]) => `- [${path}](${path}): ${holds}`).join("\n")}

## Pages that need a browser with scripts

They show the visitor's own account or run in the page: ${NEED_A_BROWSER.join(", ")}.

[/cash](/cash) also needs one. Where the site has mainnet turned on, it exchanges bolivianos and USDC on Stellar mainnet through Pollar, with real money. The home opens the same from Receive and Send.

## Code

- [Repository](${repository})
`;

export function GET() {
  return new Response(TEXT, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
