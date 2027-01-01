"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { forgetPayees } from "@/lib/cash-payee";
import {
  PotosiError,
  isPotosiError,
  mockBackend,
  capabilitiesOf,
  pollarKey,
  pollarMainnetKey,
  tabStore,
  type Address,
  type Backend,
  type Balances,
  type CloseClock,
  type Effects,
  type EntryStep,
  type Health,
  type Limit,
  type MockWorld,
  type Mode,
  type Operation,
  type PollarAccess,
  type PollarQuestion,
  type PollarSignIn,
  type PollarStep,
  type PollarWay,
  type Position,
  type PotosiClient,
  type PriceInfo,
  type Receipt,
  type Standing,
} from "@/lib/potosi";
import { useActiveMode } from "./use-network";

export interface AccountSnapshot {
  address: Address;
  balances: Balances;
  position: Position;
  limit: Limit;
  /** The most bonds that can go back to the wallet now. */
  withdrawable: bigint;
  /** Whether the loan was reported over the close line, and the wait. */
  clock: CloseClock;
  /** The vault's caps, where they are small enough to meet: on mainnet. */
  standing?: Standing | null;
}

/** Everything a screen needs to render, read through PotosiClient in one go. */
export interface Snapshot {
  price: PriceInfo;
  health: Health;
  history: Receipt[];
  /** null until the visitor enters the demo. */
  account: AccountSnapshot | null;
}

export interface PotosiContextValue {
  mode: Mode;
  /** Signs as the demo account once there is one. null while the mode is starting. */
  client: PotosiClient | null;
  account: Address | null;
  /** null while the first read is in flight. */
  snapshot: Snapshot | null;
  /** Why the last read failed, in one sentence. The snapshot, if any, is then an old one. */
  readProblem: string | null;
  /** Reads everything again. */
  refresh: () => void;
  /** Reads everything again and waits for it, so that the next screen starts with the new numbers. */
  settle: () => Promise<void>;
  /**
   * Creates a test account and gives it test bonds. No wallet needed. On
   * testnet it takes several seconds and can fail.
   * `bonds` defaults to the full faucet amount; with zero it starts empty.
   * A press that comes before the app has loaded waits for it.
   */
  enterDemo: (bonds?: bigint, onStep?: (step: EntryStep) => void) => Promise<Address>;
  /** Brings the account's bonds up to `amount` from the bond's faucet, and reads the account again. */
  takeTestBonds: (amount: bigint) => Promise<void>;
  /**
   * Passkey accounts, on testnet with a fee sponsor. null everywhere else.
   * `active` says the account on screen is one.
   */
  passkey: {
    active: boolean;
    /** Whether this browser already made one here. */
    known: () => boolean;
    /** With `bonds` the account also takes that many test bonds, which is a second prompt. */
    create: (bonds?: bigint) => Promise<void>;
    signIn: (bonds?: bigint) => Promise<void>;
    signOut: () => Promise<void>;
  } | null;
  /** The visitor's own wallet extension, on testnet. null in mock mode and while the mode is starting. */
  wallet: {
    networkName: string;
    /** What the extension is called, when only one can be behind it. */
    name: string | null;
    connect: () => Promise<void>;
    /** Whether the account on screen is the wallet's. */
    active: boolean;
    /** Calls back when the wallet is asked to sign and when it has answered. Returns the way to stop. */
    onAsk: (listener: (asking: boolean) => void) => () => void;
  } | null;
  /** Signing in through Pollar, on testnet with its key. null everywhere else and while the mode is starting. */
  pollar: {
    /** How the account on screen came in, or null when it is not one of Pollar's. */
    active: PollarWay | null;
    /** The wallet chosen at the way in, when it is one. */
    walletName: string | null;
    load: PollarAccess["load"];
    wallets: PollarAccess["wallets"];
    signIn: (what: PollarSignIn, onStep?: (step: PollarStep) => void) => Promise<void>;
    cancel: () => void;
    /** Calls back when the visitor's own wallet is asked to sign and when it has answered. Returns the way to stop. */
    onAsk: (listener: (asking: boolean) => void) => () => void;
    onQuestion: (listener: (question: PollarQuestion | null) => void) => () => void;
  } | null;
  /** Whether a session of Pollar's ended by itself in this visit, and nobody has entered since. */
  ended: boolean;
  /** Whether the ways in are Pollar's. Known from the first render, before the mode has started. */
  withPollar: boolean;
  /** Whether the account on screen is a test one that this browser made: leaving it loses it for good. */
  testAccount: boolean;
  /** Ends the visit of whichever account is on screen. */
  leave: () => Promise<void>;
  /** The key this tab can name as a helper and sign with, on testnet. null in mock mode. */
  helperKey: Backend["helperKey"];
  /** The project's helper. null while there is none to offer. */
  hostedHelper: Address | null;
  /** The visitor's own contracts for Break It, on testnet. null in mock mode and while the mode is starting. */
  breakIt: Backend["breakIt"];
  /** Forgets the account. In mock mode the whole simulated world starts again on Friday. */
  resetDemo: () => void;
  simulate: (operation: Operation) => Promise<Effects>;
  submit: (operation: Operation) => Promise<Receipt>;
  /** Who the demo pays its invoices to. null while the mode is starting. */
  payee: Backend["payee"] | null;
  /**
   * Mock-only controls (clock, issuer, oracles). null outside mock mode,
   * where time and the issuer are real.
   */
  demo: MockWorld | null;
}

const PotosiContext = createContext<PotosiContextValue | null>(null);

export interface PotosiProviderProps {
  children: ReactNode;
  /** Tests inject a prepared world and account, or a whole backend. */
  world?: MockWorld;
  account?: Address;
  backend?: Backend;
}

/** Longest wait for fresh balances after a confirmed transaction. */
const SETTLE_MS = 3_000;

/** The first screens wait longer: the next one is chosen by what is owed now. */
const NEXT_SCREEN_MS = 20_000;

const NO_ANSWER = "Could not read the current numbers. Trying again shortly.";

function notReady(): never {
  throw new Error("The app is still starting. Try again in a moment.");
}

/** The backend, for whoever needs it before it has loaded. */
function opening() {
  let open!: (backend: Backend) => void;
  let fail!: (error: Error) => void;
  const backend = new Promise<Backend>((resolve, reject) => {
    open = resolve;
    fail = reject;
  });
  // Nobody may be waiting for it: the page says by itself that it did not load.
  backend.catch(() => {});
  return { backend, open, fail };
}

async function readSnapshot(client: PotosiClient, account: Address | null): Promise<Snapshot> {
  const [price, health, history, accountSnapshot] = await Promise.all([
    client.price(),
    client.health(),
    client.history(),
    account === null
      ? null
      : Promise.all([client.balances(account), client.position(account), client.limit(account), client.withdrawable(account), client.closeClock(account), client.standing(account)]).then(
          ([balances, position, limit, withdrawable, clock, standing]) => ({ address: account, balances, position, limit, withdrawable, clock, standing }),
        ),
  ]);
  return { price, health, history, account: accountSnapshot };
}

/** Another network is another visit: everything that was read or signed in on the one before goes with it. */
export function PotosiProvider(props: PotosiProviderProps) {
  const active = useActiveMode();
  const mode = props.backend?.mode ?? (props.world ? "mock" : active);
  return <OnNetwork key={mode} {...props} mode={mode} />;
}

function OnNetwork({ children, mode, world, account: injectedAccount, backend: injectedBackend }: PotosiProviderProps & { mode: Mode }) {
  const [backend, setBackend] = useState<Backend | null>(
    () => injectedBackend ?? (world ? mockBackend(world) : null),
  );
  const [loading] = useState(opening);
  const [account, setAccount] = useState<Address | null>(injectedAccount ?? null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [readProblem, setReadProblem] = useState<string | null>(null);
  const client = useMemo<PotosiClient | null>(() => backend?.client(account) ?? null, [backend, account]);
  const readSequence = useRef(0);
  const lastRead = useRef<Promise<void>>(Promise.resolve());

  // Both modes remember the visit in the tab, which only the browser can read,
  // so neither starts on the server. Testnet mode brings the Stellar SDK with
  // it, which is loaded only when used.
  useEffect(() => {
    if (backend !== null) return;
    let cancelled = false;
    const start =
      mode === "mock"
        ? Promise.resolve(() => mockBackend(undefined, tabStore()))
        : import("@/lib/potosi/soroban").then(({ testnetBackend, mainnetBackend }) => () => {
            const real = pollarMainnetKey(mode);
            if (mode === "mainnet") return mainnetBackend(real === null ? {} : { pollar: () => import("./pollar-mainnet-client").then(({ pollarMainnetClient }) => pollarMainnetClient(real)) });
            const key = pollarKey(mode);
            // Its packages are a download of their own, which waits until somebody signs in with them.
            return testnetBackend(key === null ? {} : { pollar: () => import("./pollar-client").then(({ pollarClient }) => pollarClient(key)) });
          });
    start.then(
      (create) => {
        if (cancelled) return;
        const loaded = create();
        setAccount(loaded.restore());
        setBackend(loaded);
        loading.open(loaded);
      },
      () => {
        if (cancelled) return;
        setReadProblem("The app did not load completely. Reload the page.");
        loading.fail(new PotosiError("NetworkUnavailable"));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [backend, mode, loading]);

  const refresh = useCallback(() => {
    if (client === null) return;
    const sequence = (readSequence.current += 1);
    // A newer read may have started while this one was in flight: only the last one counts.
    lastRead.current = readSnapshot(client, account).then(
      (next) => {
        if (sequence !== readSequence.current) return;
        setSnapshot(next);
        setReadProblem(null);
      },
      (error: unknown) => {
        if (sequence === readSequence.current) setReadProblem(isPotosiError(error) ? error.message : NO_ANSWER);
      },
    );
  }, [client, account]);

  useEffect(() => {
    if (backend === null) return;
    refresh();
    const unsubscribe = backend.subscribe(refresh);
    if (backend.refreshSecs === null) return unsubscribe;
    // Other people move a real network too.
    const timer = setInterval(() => {
      if (!document.hidden) refresh();
    }, backend.refreshSecs * 1000);
    return () => {
      unsubscribe();
      clearInterval(timer);
    };
  }, [backend, refresh]);

  const settle = useCallback(async () => {
    refresh();
    await Promise.race([lastRead.current, new Promise<void>((resolve) => setTimeout(resolve, NEXT_SCREEN_MS))]);
  }, [refresh]);

  const enterDemo = useCallback(
    async (bonds?: bigint, onStep?: (step: EntryStep) => void) => {
      const address = await (backend ?? (await loading.backend)).enter(bonds, onStep);
      setAccount(address);
      return address;
    },
    [backend, loading],
  );

  const takeTestBonds = useCallback(
    async (amount: bigint) => {
      if (backend === null || account === null) return notReady();
      await backend.takeTestBonds(account, amount);
      await settle();
    },
    [backend, account, settle],
  );

  /** The backend whose site said it has no sponsor. */
  const [unsponsored, setUnsponsored] = useState<Backend | null>(null);
  useEffect(() => {
    // Where people sign in through Pollar nobody asks for it.
    if (backend?.pollar) return;
    let cancelled = false;
    void backend?.passkey?.offered?.().then((offered) => {
      if (!cancelled && !offered) setUnsponsored(backend);
    });
    return () => {
      cancelled = true;
    };
  }, [backend]);

  const passkey = useMemo<PotosiContextValue["passkey"]>(() => {
    const access = backend?.passkey;
    if (!backend || !access) return null;
    // An account already signed in keeps its way out.
    // One kind of passkey is offered: where people sign in through Pollar it is that one.
    if ((unsponsored === backend || backend.pollar !== null) && access.current() === null) return null;
    const open = async (enter: () => Promise<Address>) => {
      const address = await enter();
      setSnapshot(null);
      setAccount(address);
    };
    return {
      active: account !== null && access.current() === account,
      known: access.known,
      create: (bonds) => open(() => access.create(bonds)),
      signIn: (bonds) => open(() => access.signIn(bonds)),
      signOut: async () => {
        await access.signOut();
        setSnapshot(null);
        setAccount(backend.restore());
      },
    };
  }, [backend, account, unsponsored]);

  const resetDemo = useCallback(() => {
    setSnapshot(null);
    setAccount(null);
    setBackend((current) => current?.reset() ?? null);
  }, []);

  const wallet = useMemo<PotosiContextValue["wallet"]>(() => {
    const access = backend?.wallet;
    if (!access) return null;
    return {
      networkName: access.networkName,
      name: access.name ?? null,
      connect: async () => {
        const address = await access.connect();
        setSnapshot(null);
        setAccount(address);
      },
      active: account !== null && access.current() === account,
      onAsk: (listener) => access.onAsk?.(listener) ?? (() => {}),
    };
  }, [backend, account]);

  const [ended, setEnded] = useState(false);
  const pollar = useMemo<PotosiContextValue["pollar"]>(() => {
    const access = backend?.pollar;
    if (!access) return null;
    const current = access.current();
    return {
      active: account !== null && current?.address === account ? current.way : null,
      walletName: current?.wallet ?? null,
      load: access.load,
      wallets: access.wallets,
      signIn: async (what, onStep) => {
        const address = await access.signIn(what, onStep);
        setEnded(false);
        setSnapshot(null);
        setAccount(address);
      },
      cancel: access.cancel,
      onAsk: access.onAsk,
      onQuestion: access.onQuestion,
    };
  }, [backend, account]);

  // The session can also end at Pollar, or in another tab.
  useEffect(() => backend?.pollar?.onEnd(() => {
    setSnapshot(null);
    setAccount(backend.restore());
    setEnded(true);
  }), [backend]);

  const testAccount = capabilitiesOf(mode).browserKeys && account !== null && passkey?.active !== true && !pollar?.active && backend?.wallet?.current() !== account;

  const leave = useCallback(async () => {
    if (passkey?.active) return passkey.signOut();
    if (backend?.pollar && pollar?.active) {
      forgetPayees();
      const gone = backend.pollar.signOut();
      setSnapshot(null);
      setAccount(backend.restore());
      return gone;
    }
    const access = backend?.wallet;
    if (!access || access.current() !== account) return resetDemo();
    access.disconnect();
    setSnapshot(null);
    setAccount(backend?.restore() ?? null);
  }, [backend, account, passkey, pollar, resetDemo]);

  const value = useMemo<PotosiContextValue>(
    () => ({
      mode,
      client,
      account,
      snapshot,
      readProblem,
      refresh,
      settle,
      enterDemo,
      takeTestBonds,
      passkey,
      wallet,
      pollar,
      ended,
      withPollar: injectedBackend === undefined ? pollarKey(mode) !== null || pollarMainnetKey(mode) !== null : injectedBackend.pollar !== null,
      testAccount,
      leave,
      helperKey: backend?.helperKey ?? null,
      hostedHelper: backend?.hostedHelper ?? null,
      breakIt: backend?.breakIt ?? null,
      resetDemo,
      simulate: async (operation) => (client ?? notReady()).simulate(operation),
      submit: async (operation) => {
        const receipt = await (client ?? notReady()).submit(operation);
        // The submission has started a new read. Waiting for it keeps "Done" from
        // appearing next to old balances, but a slow network must not hide the result.
        await Promise.race([lastRead.current, new Promise((resolve) => setTimeout(resolve, SETTLE_MS))]);
        return receipt;
      },
      payee: backend?.payee ?? null,
      demo: backend?.demo ?? null,
    }),
    [mode, client, account, snapshot, readProblem, refresh, settle, enterDemo, takeTestBonds, passkey, wallet, pollar, ended, injectedBackend, testAccount, leave, resetDemo, backend],
  );

  return <PotosiContext.Provider value={value}>{children}</PotosiContext.Provider>;
}

export function usePotosi(): PotosiContextValue {
  const value = useContext(PotosiContext);
  if (value === null) throw new Error("usePotosi must be used inside PotosiProvider");
  return value;
}
