/**
 * What a test needs to enter with a passkey: Chromium's virtual authenticator
 * in place of the fingerprint reader, and a fee sponsor. The sponsor is the
 * app's own route, or with `E2E_SPONSOR=service` the standalone service.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { Keypair } from "@stellar/stellar-sdk";
import { expect, type CDPSession, type Page } from "@playwright/test";

const SPONSOR_PORT = Number(process.env.E2E_SPONSOR_PORT ?? 3187);
/** The key of the app's own sponsor, set by playwright.config.ts. */
const IN_APP_SECRET = process.env.E2E_SPONSOR_SECRET;

export interface RunningSponsor {
  address: string;
  stop: () => Promise<void>;
}

/** Makes sure a funded sponsor answers. */
export async function startSponsor(baseURL: string): Promise<RunningSponsor> {
  // A new key for this run, funded by Friendbot and forgotten with it.
  const keypair = IN_APP_SECRET ? Keypair.fromSecret(IN_APP_SECRET) : Keypair.random();
  const address = keypair.publicKey();
  const funded = await fetch(`https://friendbot.stellar.org/?addr=${address}`);
  if (IN_APP_SECRET) {
    // The app's key outlives one file, so a later one finds it funded already.
    expect((await fetch(`${baseURL}/api/sponsor/health`)).ok).toBe(true);
    return { address, stop: async () => {} };
  }
  expect(funded.ok).toBe(true);
  const log: string[] = [];
  const service = spawn(process.execPath, ["--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "services/sponsor/main.ts"], {
    env: {
      ...process.env,
      POTOSI_SPONSOR_SECRET: keypair.secret(),
      POTOSI_SPONSOR_PORT: String(SPONSOR_PORT),
      POTOSI_SPONSOR_ORIGINS: new URL(baseURL).origin,
      // Every test of a file asks from this machine's one address, one after the other and as fast as the
      // network confirms, which is a call every five seconds: more than a person's part of the minute, and
      // of the day. Here that address stands for everybody, so it has the minute of the readable requests
      // and the whole day of this sponsor, which lives as long as the file.
      POTOSI_SPONSOR_PAID_PER_MINUTE: "20",
      POTOSI_SPONSOR_DAILY_PER_ADDRESS: "500",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const stream of [service.stdout, service.stderr]) stream.on("data", (chunk) => log.push(String(chunk)));
  await expect(async () => {
    expect((await fetch(`http://localhost:${SPONSOR_PORT}/health`)).ok).toBe(true);
  }).toPass({ timeout: 30_000 });
  return {
    address,
    stop: async () => {
      // The next file listens on the same port.
      if (service.exitCode === null && service.kill()) await once(service, "exit");
      if (log.length > 0) console.log(log.join(""));
    },
  };
}

/** A platform authenticator that keeps passkeys and always recognises its owner. */
export async function virtualAuthenticator(page: Page): Promise<{ cdp: CDPSession; authenticatorId: string }> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
    options: {
      protocol: "ctap2",
      transport: "internal",
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  return { cdp, authenticatorId };
}
