"use client";

import "@pollar/react/styles.css";
import { PollarProvider, usePollar } from "@pollar/react";
import { stellarWalletsKitAdapters } from "@pollar/stellar-wallets-kit-adapter";
import { Networks } from "@creit.tech/stellar-wallets-kit";
import type { AuthState } from "@pollar/core";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button, Notice, Row, SECTION, SECTION_TITLE, TEXT_LINK } from "@/app/ui/primitives";
import { asItCame, COLUMNS, rowOf, signInOf, tableText, tryRouteA, type Attempt } from "@/lib/pollar-proof/route-a";
import { fundWithFriendbot, readFee, readXlm } from "@/lib/pollar-proof/testnet";
import { SCALE } from "@/lib/potosi/units";
import { SorobanClient } from "@/lib/potosi/soroban/client";
import { encodeAddress, encodeAmount } from "@/lib/potosi/soroban/codec";
import { accountUrl, transactionUrl } from "@/lib/potosi/soroban/deployment";
import { SorobanNetwork } from "@/lib/potosi/soroban/network";
import type { Signers } from "@/lib/potosi/soroban/signer";
import { SessionStore, memoryStore } from "@/lib/potosi/soroban/store";

/** Test bonds asked for and set aside at each press. The faucet gives one account 10,000 in all. */
const BONDS = 10n;

export default function PollarCheck({ apiKey }: { apiKey: string }) {
  // The visitor's own wallet signs in with SEP-10 and signs in its extension, not at Pollar.
  const [walletAdapters] = useState(() => stellarWalletsKitAdapters({ network: Networks.TESTNET }));
  return (
    // "auto" asks nothing by itself: the dashboard's setting decides, as the stricter of the two wins.
    // Someone who signs with a passkey is asked every time, whatever the two say. The network is the key's.
    <PollarProvider client={{ apiKey, confirmation: "auto", walletAdapters }}>
      <Check />
    </PollarProvider>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={`${SECTION} space-y-3`}>
      <h2 className={SECTION_TITLE}>{title}</h2>
      {children}
    </section>
  );
}

function Check() {
  const { login, openLoginModal, logout, isAuthenticated, verified, wallet, hasWallet, createWallet, appConfig, configStatus, passkeySigning, getClient } = usePollar();
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [xlm, setXlm] = useState<string | null | undefined>(undefined);
  const [attempts, setAttempts] = useState<Attempt[]>([]);
  const [copied, setCopied] = useState(false);
  const network = useMemo(() => new SorobanNetwork(), []);
  const address = wallet?.address ?? null;
  const signIn = wallet === null ? "-" : signInOf(wallet, passkeySigning?.active);
  const { application, styles } = appConfig;

  useEffect(() => getClient().onAuthStateChange(setAuth), [getClient]);

  useEffect(() => {
    if (address !== null) readXlm(address).then(setXlm, (error: unknown) => setProblem(asItCame(error)));
  }, [address]);

  const readAccount = useCallback(async () => {
    if (address !== null) setXlm(await readXlm(address));
  }, [address]);

  /** One thing at a time. A failure is shown as it came. */
  async function run(what: string, work: () => Promise<unknown>) {
    setBusy(what);
    setProblem(null);
    try {
      await work();
    } catch (error) {
      setProblem(asItCame(error));
    } finally {
      setBusy(null);
    }
  }

  const routeA = (call: string, work: (signers: Signers, user: string) => Promise<unknown>) =>
    run(call, async () => {
      if (wallet === null || address === null) return;
      const attempt = await tryRouteA(call, { network, pollar: getClient(), address, signIn, readFee }, (signers) => work(signers, address));
      setAttempts((before) => [...before, attempt]);
      await readAccount();
    });

  const takeBonds = () =>
    routeA("bond.faucet", (signers, user) =>
      signers(user)!.send({ contractId: network.deployment.bond, method: "faucet", args: [encodeAddress(user), encodeAmount(BONDS * SCALE)] }),
    );

  const deposit = () =>
    routeA("vault.deposit", (signers, user) =>
      new SorobanClient(network, new SessionStore(memoryStore(), network.deployment.vault), user, undefined, signers).submit({
        kind: "deposit",
        user,
        amount: BONDS * SCALE,
      }),
    );

  const button = (what: string, label: string, onClick: () => void, disabled = false) => (
    <Button variant="secondary" pending={busy === what} disabled={busy !== null || disabled} onClick={onClick}>
      {label}
    </Button>
  );

  return (
    <>
      <Section title="1. Sign in">
        <dl>
          <Row label="App settings from Pollar" value={<span data-testid="pollar-config">{configStatus}</span>} />
          {configStatus === "ready" ? (
            <>
              <Row label="Passkey sign-in, in the dashboard" value={<span data-testid="pollar-passkey-login">{styles.passkeyLogin ? "on" : "off"}</span>} />
              <Row label="Networks, in the dashboard" value={application.chains.join(", ") || "none"} />
              <Row label="When a wallet is created, in the dashboard" value={application.walletProvisioning ?? "not reported"} />
            </>
          ) : null}
          <Row label="Sign-in" value={<span data-testid="pollar-auth">{auth?.step ?? "…"}</span>} />
          <Row label="Session confirmed by Pollar" value={verified ? "yes" : "no"} />
        </dl>
        {configStatus === "error" ? (
          <Notice tone="danger" title="Pollar did not give this page its settings, so nobody can sign in" testId="pollar-config-error">
            The usual reason is that this address is not allowed. In Pollar&apos;s dashboard, under Developers &gt; Websites, add {window.location.origin} to Allowed origins and to
            Allowed redirect URIs, and load this page again. The browser hides Pollar&apos;s answer from the page when the address is not allowed.
          </Notice>
        ) : null}
        {configStatus === "ready" && (!application.chains.includes("STELLAR") || application.walletProvisioning === "NONE") ? (
          <Notice tone="warning" title="The dashboard gives nobody a Stellar wallet" testId="pollar-no-wallets">
            Under Wallets &gt; Settings, enable Stellar and have the wallet created at login. Without Stellar, Pollar&apos;s window does not offer the visitor&apos;s own wallet either.
          </Notice>
        ) : null}
        {auth?.step === "error" ? <Notice tone="danger" title="Pollar's sign-in error, as it came"><Raw text={asItCame(auth)} /></Notice> : null}
        {isAuthenticated ? (
          button("logout", "Sign out", logout)
        ) : (
          <>
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => login({ provider: "google" })}>Sign in with Google</Button>
              <Button variant="secondary" onClick={openLoginModal}>Sign in with my own wallet (Pollar&apos;s window, under Wallet)</Button>
              <Button variant="secondary" onClick={() => getClient().loginWithPasskey()}>Sign in with a passkey I have</Button>
              <Button variant="secondary" onClick={() => getClient().signUpWithPasskey()}>Create an account with a new passkey</Button>
            </div>
            <p className="text-small text-muted">
              A new passkey opens a new account with another wallet, also for someone who already has one through Google. It works only on this domain, {window.location.hostname}.
            </p>
          </>
        )}
      </Section>

      {isAuthenticated ? (
        <Section title="2. The wallet">
          {wallet === null ? (
            <>
              <p>{hasWallet ? "There is a wallet, but not on Stellar." : "There is no wallet yet."}</p>
              {button("create", "Create the wallet", () => void run("create", () => createWallet()))}
            </>
          ) : (
            <>
              <dl>
                <Row label="Address" value={<a className={`${TEXT_LINK} break-all`} href={accountUrl(wallet.address)} target="_blank" rel="noreferrer">{wallet.address}</a>} />
                <Row label="Sign-in used" value={signIn} />
                <Row label="Readiness (provisioning)" value={wallet.provisioning ?? "not reported"} />
                <Row label="Funding mode" value={wallet.fundingMode ?? "not reported"} />
                <Row label="Test XLM, from the ledger" value={xlm === undefined ? "not read" : (xlm ?? "the account is not on testnet yet")} />
              </dl>
              <div className="flex flex-wrap gap-3">
                {button("read", "Read again", () => void run("read", async () => {
                  await getClient().refreshWalletState();
                  await readAccount();
                }))}
                {button("fund", "Fund with testnet Friendbot", () => void run("fund", async () => {
                  await fundWithFriendbot(wallet.address);
                  await network.waitForAccount(wallet.address);
                  await readAccount();
                }))}
              </div>
              <p className="text-small text-muted">Fund it only if a call was not sponsored and the wallet has no XLM. Try without it first: that is what shows whether Pollar pays.</p>
            </>
          )}
        </Section>
      ) : null}

      {address !== null && isAuthenticated ? (
        <Section title="3. Route A: the wallet is the source and signs, Pollar sends">
          <div className="flex flex-wrap gap-3">
            {button("bond.faucet", `Get ${BONDS} test bonds`, () => void takeBonds(), !verified)}
            {button("vault.deposit", `Set ${BONDS} bonds aside in the vault`, () => void deposit(), !verified)}
          </div>
        </Section>
      ) : null}

      {problem === null ? null : <Notice tone="danger" title="The error, as it came"><Raw text={problem} /></Notice>}

      {attempts.length > 0 ? (
        <Section title="Results">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-note" data-testid="pollar-results">
              <thead>
                <tr>{COLUMNS.map((column) => <th key={column} className="border-b border-line p-2">{column}</th>)}</tr>
              </thead>
              <tbody>
                {attempts.map((attempt, index) => (
                  <tr key={index}>
                    {rowOf(attempt).map((cell, column) => (
                      <td key={COLUMNS[column]} className="max-w-[320px] border-b border-line p-2 align-top break-all">
                        {COLUMNS[column] === "Transaction" && attempt.hash !== null ? (
                          <a className="underline" href={transactionUrl(attempt.hash)} target="_blank" rel="noreferrer">{cell}</a>
                        ) : cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Button
            variant="secondary"
            onClick={() => void navigator.clipboard.writeText(tableText(attempts)).then(() => setCopied(true), (error: unknown) => setProblem(asItCame(error)))}
          >
            {copied ? "Copied. Copy again" : "Copy the table"}
          </Button>
        </Section>
      ) : null}
    </>
  );
}

const Raw = ({ text }: { text: string }) => <pre className="text-note break-all whitespace-pre-wrap">{text}</pre>;
