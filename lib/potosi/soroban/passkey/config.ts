/**
 * What the passkey accounts are made of on testnet. The account code and the
 * verifier are the ones Smart Account Kit publishes; see docs/entry.md.
 */
import deployment from "../../../../deployments/passkey-testnet.json";

export const PASSKEY_DEPLOYMENT = {
  accountWasmHash: deployment.accountWasmSha256,
  webauthnVerifier: deployment.webauthnVerifier,
};

const LOCAL_SPONSOR = "http://localhost:8787";

/**
 * Where the fee sponsor is. Without a configured address only an app running on
 * this machine looks for one, so a published site never points at localhost.
 * A path such as `/api/sponsor` is this site's own, so it needs a page.
 */
export function sponsorUrl(
  configured: string | undefined = process.env.NEXT_PUBLIC_POTOSI_SPONSOR_URL,
  hostname: string | undefined = typeof window === "undefined" ? undefined : window.location.hostname,
  origin: string | undefined = typeof window === "undefined" ? undefined : window.location.origin,
): string | null {
  if (configured?.startsWith("/")) return origin === undefined ? null : new URL(configured, origin).href.replace(/\/+$/, "");
  if (configured) return configured.replace(/\/+$/, "");
  return hostname === "localhost" ? LOCAL_SPONSOR : null;
}
