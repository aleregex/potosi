/**
 * The pure part of scripts/admin-two-of-three.ts: what the signers of an account
 * allow, and the commands that change them. No network, no keys.
 */

/** The parts of Horizon's account that say who signs and how much it takes. */
export interface AccountSigners {
  thresholds: { low_threshold: number; med_threshold: number; high_threshold: number };
  signers: ReadonlyArray<{ key: string; weight: number; type: string }>;
}

export const TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";

/** Throws unless both the recorded deployment and the server answering are testnet's. */
export function assertTestnet(deploymentNetwork: string, horizonPassphrase: string): void {
  if (deploymentNetwork !== "testnet") throw new Error(`deployments/testnet.json is for "${deploymentNetwork}": testnet only`);
  if (horizonPassphrase !== TESTNET_PASSPHRASE) throw new Error(`Horizon answers for "${horizonPassphrase}": testnet only`);
}

/** Why the account does not need 2 of 3 signatures. Empty when it does. */
export function notTwoOfThree({ thresholds, signers }: AccountSigners): string[] {
  const active = signers.filter(({ weight }) => weight > 0);
  if (active.length !== 3) return [`${active.length} ${active.length === 1 ? "signer has" : "signers have"} weight, not 3`];
  if (active.some(({ type }) => type !== "ed25519_public_key")) return ["a signer is not an ordinary key"];
  const weights = active.map(({ weight }) => weight).sort((a, b) => a - b);
  const found: string[] = [];
  for (const [name, threshold] of Object.entries(thresholds)) {
    // No key may reach it alone, and the two lightest must.
    if (weights[2] >= threshold) found.push(`${name} ${threshold}: one signature is enough`);
    else if (weights[0] + weights[1] < threshold) found.push(`${name} ${threshold}: two signatures may not be enough`);
  }
  return found;
}

export type Shape = "one-key" | "two-of-three" | "other";

/** `one-key` is how the CLI creates an account: the master key alone, thresholds at zero. */
export function shape(account: AccountSigners, address: string): Shape {
  if (notTwoOfThree(account).length === 0) return "two-of-three";
  const active = account.signers.filter(({ weight }) => weight > 0);
  const alone = active.length === 1 && active[0].key === address;
  const open = Object.values(account.thresholds).every((threshold) => threshold <= (active[0]?.weight ?? 0));
  return alone && open ? "one-key" : "other";
}

export function describeSigners({ thresholds, signers }: AccountSigners): string[] {
  return [
    `thresholds  low ${thresholds.low_threshold}, medium ${thresholds.med_threshold}, high ${thresholds.high_threshold}`,
    ...signers.map(({ key, weight }) => `signer      ${key}  weight ${weight}`),
  ];
}

/** The `stellar` CLI identities that sign: the admin's and the two added. */
export interface Names {
  admin: string;
  second: string;
  third: string;
  /** Where the CLI keeps them, when it is not the usual place. */
  configDir?: string;
  /** The account to check, when it is not the recorded admin. */
  account?: string;
  /** The public keys of two other people, who keep and use their own keys. */
  theirs?: { second: string; third: string };
}

export function checkNames({ admin, second, third, configDir, theirs }: Names): void {
  if (theirs) {
    for (const key of [theirs.second, theirs.third]) if (!/^G[A-Z2-7]{55}$/.test(key)) throw new Error(`"${key}" is not a public key: the other two send that and nothing else`);
    if (theirs.second === theirs.third) throw new Error("the two other people need two different keys");
  }
  for (const name of [admin, second, third]) {
    // They go into commands that are pasted into a shell.
    if (!/^[A-Za-z0-9_][A-Za-z0-9_-]*$/.test(name)) throw new Error(`"${name}" is not the name of an identity`);
  }
  if (new Set([admin, second, third]).size !== 3) throw new Error("the three identities need three different names");
  if (configDir !== undefined && !/^[\w./-]+$/.test(configDir)) throw new Error("the config folder has characters a shell would read");
}

export interface Step {
  title: string;
  commands: string;
  expect: string;
}

function tools({ admin, configDir }: Names) {
  const where = configDir === undefined ? "" : ` --config-dir ${configDir}`;
  const network = `--network testnet${where}`;
  return {
    where,
    network,
    source: `--source-account ${admin} ${network}`,
    address: (name: string) => `"$(stellar keys public-key ${name}${where})"`,
    sign: (name: string) => `stellar tx sign --sign-with-key ${name} ${network}`,
    send: `stellar tx send ${network}`,
  };
}

/** Testnet only: an override left in the shell could point the commands elsewhere. */
export const CLEAN_SHELL = "unset STELLAR_RPC_URL STELLAR_RPC_HEADERS STELLAR_NETWORK_PASSPHRASE STELLAR_NETWORK";

/** In stroops. With 200, a transaction was left out of the ledgers of a busy testnet until the CLI gave up waiting. */
const INCLUSION_FEE = 100_000;

const WITH_A_WALLET = '# (with a wallet extension and no CLI: docs/running.md, "If a signer uses a wallet extension instead of the CLI")';

/** From the admin's key alone to 2 of 3. */
const SCRIPT = "node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/admin-two-of-three.ts";

export function setupSteps(names: Names): Step[] {
  const { admin, second, third, theirs } = names;
  const t = tools(names);
  return [
    theirs
      ? {
          title: "Name the two public keys that the other two sent. Only public keys: their secret keys stay with them",
          commands: `stellar keys add ${second} --public-key ${theirs.second}${t.where}\nstellar keys add ${third} --public-key ${theirs.third}${t.where}`,
          expect: 'For each, "Key saved with alias ..."',
        }
      : {
          title: "Make the two extra keys. They are signers only: no account to fund",
          commands: `stellar keys generate ${second}${t.where}\nstellar keys generate ${third}${t.where}`,
          expect: 'For each, "Key saved with alias ...". No secret is printed',
        },
    {
      title: "Add both and ask for 2, in one transaction. One signature is still enough for this one",
      commands: [
        `stellar tx new set-options ${t.source} --build-only --inclusion-fee ${INCLUSION_FEE} \\`,
        `    --signer ${t.address(second)} --signer-weight 1 \\`,
        `  | stellar tx op add set-options ${t.source} \\`,
        `    --signer ${t.address(third)} --signer-weight 1 --low-threshold 2 --med-threshold 2 --high-threshold 2 \\`,
        `  | ${t.sign(admin)} \\`,
        `  | ${t.send}`,
      ].join("\n"),
      expect: '"Signing transaction: <hash>", then JSON with "status": "SUCCESS"',
    },
    {
      title: "Check it",
      commands: `${SCRIPT} --check${names.account === undefined ? "" : ` --account ${names.account}`}`,
      expect: "OK: <address> needs 2 of 3 signatures",
    },
    theirs
      ? {
          title: "Prove that each of the other two signs, with a transaction that changes nothing. Do one person at a time",
          commands: [second, third]
            .map((other) =>
              [
                `stellar tx new bump-sequence --bump-to 0 ${t.source} --build-only --inclusion-fee ${INCLUSION_FEE} \\`,
                `  | ${t.sign(admin)} > prove-${other}.xdr`,
                `# Send prove-${other}.xdr to that person. On their own computer, with their own identity, they run:`,
                `#   stellar tx sign --sign-with-key potosi-admin --network testnet prove-${other}.xdr > signed-${other}.xdr`,
                WITH_A_WALLET,
                `# and send signed-${other}.xdr back. Then:`,
                `${t.send} signed-${other}.xdr`,
              ].join("\n"),
            )
            .join("\n"),
          expect: 'For each, "status": "SUCCESS". Send nothing else from the admin while a file is away: it stops being valid',
        }
      : {
          title: "Prove that each new key signs, with a transaction that changes nothing",
          commands: [second, third]
            .map((other) =>
              [
                `stellar tx new bump-sequence --bump-to 0 ${t.source} --build-only --inclusion-fee ${INCLUSION_FEE} \\`,
                `  | ${t.sign(admin)} \\`,
                `  | ${t.sign(other)} \\`,
                `  | ${t.send}`,
              ].join("\n"),
            )
            .join("\n"),
          expect: 'Twice, "status": "SUCCESS". If one fails, undo with the key that worked',
        },
  ];
}

/** A contract call signed by two, and the way back. */
export function afterSteps(names: Names): Step[] {
  const { admin, second, third, theirs } = names;
  const t = tools(names);
  /** The two signatures and the sending, at the end of a pipe. With another person's key the second one travels as a file. */
  const signAndSend = (file: string) =>
    theirs
      ? [
          `  | ${t.sign(admin)} > ${file}.xdr`,
          `# Send ${file}.xdr to the holder of ${second}, who runs, on their own computer:`,
          `#   stellar tx sign --sign-with-key potosi-admin --network testnet ${file}.xdr > signed-${file}.xdr`,
          WITH_A_WALLET,
          `# and sends signed-${file}.xdr back. Then:`,
          `${t.send} signed-${file}.xdr`,
        ]
      : [`  | ${t.sign(admin)} \\`, `  | ${t.sign(second)} \\`, `  | ${t.send}`];
  return [
    {
      title: "A contract call as the admin, from now on (<C...> and <function> are yours)",
      commands: [
        `stellar contract invoke --id <C...> ${t.source} --build-only -- <function> <arguments> \\`,
        `  | stellar tx simulate ${t.source} \\`,
        ...signAndSend("call"),
      ].join("\n"),
      expect: 'JSON with "status": "SUCCESS". With one signature the network says TxBadAuth, with all three TxBadAuthExtra',
    },
    {
      title: "A contract deploy is the same, started with --wasm: with --wasm-hash the CLI refuses --build-only",
      commands: [
        `stellar contract deploy --wasm <file.wasm> --optimize=false ${t.source} --build-only -- <constructor arguments> \\`,
        `  | stellar tx simulate ${t.source} \\`,
        ...signAndSend("deploy"),
      ].join("\n"),
      expect: '"status": "SUCCESS", and the new contract\'s address in the result. The Wasm has to be uploaded already',
    },
    {
      title: "Undo: back to the admin's key alone, signed by two",
      commands: [
        `stellar tx new set-options ${t.source} --build-only --inclusion-fee ${INCLUSION_FEE} \\`,
        `    --signer ${t.address(second)} --signer-weight 0 \\`,
        `  | stellar tx op add set-options ${t.source} \\`,
        `    --signer ${t.address(third)} --signer-weight 0 --low-threshold 0 --med-threshold 0 --high-threshold 0 \\`,
        ...signAndSend("undo"),
      ].join("\n"),
      expect: '"status": "SUCCESS", and --check says one signer has weight, not 3',
    },
  ];
}

/**
 * What to decide before. `sources` is the admin of the stand-in price sources
 * that scripts/deploy-price.sh records: without one, the admin's key alone
 * is what keeps the prices fresh.
 */
export function warnings(sources: string | undefined): string[] {
  const upkeep =
    sources === undefined
      ? [
          "STOP: THIS WOULD BREAK THE UPKEEP OF THE LIVE DEMO.",
          "The stand-in price sources still have the admin as theirs, and whatever refreshes them signs",
          "with its key alone: the hourly Price reporter workflow and scripts/report-nav.ts. After 2 of 3",
          "they fail, and 12 hours later nobody can get dollars on testnet. First deploy sources with",
          'an admin of their own (scripts/deploy-price.sh --fresh --sources), then come back here.',
        ]
      : ["The stand-in price sources have an admin of their own, so the prices keep being refreshed."];
  return [
    ...upkeep,
    "",
    "After this, no script that signs as the admin alone works. The list, and what to do about each, is",
    'in docs/running.md, "Two of three signatures for the admin".',
    "Three keys on one computer protect very little: whoever gets into it has all three. Keep them in",
    "three places. Lose two and the contracts have no admin for good.",
  ];
}
