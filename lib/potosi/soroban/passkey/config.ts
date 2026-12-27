/**
 * What the passkey accounts are made of on testnet. The account code and the
 * verifier are the ones Smart Account Kit publishes; see docs/entry.md.
 */
import deployment from "../../../../deployments/passkey-testnet.json";

export const PASSKEY_DEPLOYMENT = {
  accountWasmHash: deployment.accountWasmSha256,
  webauthnVerifier: deployment.webauthnVerifier,
};

/** The sponsor inside this app (app/api/sponsor), used unless another one is named. */
const IN_APP_SPONSOR = "/api/sponsor";

/**
 * Where the fee sponsor is. A path is this site's own, so it needs a page: null
 * outside a browser. Whether that sponsor is switched on is for its health to say.
 */
export function sponsorUrl(
  configured: string | undefined = process.env.NEXT_PUBLIC_POTOSI_SPONSOR_URL,
  origin: string | undefined = typeof window === "undefined" ? undefined : window.location.origin,
): string | null {
  const address = configured || IN_APP_SPONSOR;
  if (!address.startsWith("/")) return address.replace(/\/+$/, "");
  return origin === undefined ? null : new URL(address, origin).href.replace(/\/+$/, "");
}
