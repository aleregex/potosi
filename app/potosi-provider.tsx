"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  MockClient,
  MockWorld,
  resolveMode,
  type Address,
  type Balances,
  type Effects,
  type Health,
  type Limit,
  type Mode,
  type Operation,
  type Position,
  type PotosiClient,
  type PriceInfo,
  type Receipt,
} from "@/lib/potosi";

export interface AccountSnapshot {
  address: Address;
  balances: Balances;
  position: Position;
  limit: Limit;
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
  /** Signs as the demo account once there is one. */
  client: PotosiClient;
  account: Address | null;
  /** null while the first read is in flight. */
  snapshot: Snapshot | null;
  /** Creates a test account and gives it test bonds. No wallet needed. */
  /** `bonds` defaults to the full faucet amount. */
  enterDemo: (bonds?: bigint) => Address;
  /** Throws the whole simulated world away and starts again on Friday. */
  resetDemo: () => void;
  simulate: (operation: Operation) => Promise<Effects>;
  submit: (operation: Operation) => Promise<Receipt>;
  /**
   * Mock-only controls (clock, issuer, oracles). null outside mock mode,
   * where time and the issuer are real.
   */
  demo: MockWorld | null;
}

const PotosiContext = createContext<PotosiContextValue | null>(null);

function randomSuffix(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join("");
}

export interface PotosiProviderProps {
  children: ReactNode;
  /** Tests inject a prepared world and account. */
  world?: MockWorld;
  account?: Address;
}

export function PotosiProvider({ children, world: injectedWorld, account: injectedAccount }: PotosiProviderProps) {
  const mode = resolveMode();
  const [world, setWorld] = useState(() => injectedWorld ?? new MockWorld());
  const [account, setAccount] = useState<Address | null>(injectedAccount ?? null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const client = useMemo<PotosiClient>(() => new MockClient(world, account ?? "visitor"), [world, account]);
  const readSequence = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = (readSequence.current += 1);
    const [price, health, history, accountSnapshot] = await Promise.all([
      client.price(),
      client.health(),
      client.history(),
      account === null
        ? Promise.resolve(null)
        : Promise.all([client.balances(account), client.position(account), client.limit(account)]).then(
            ([balances, position, limit]) => ({ address: account, balances, position, limit }),
          ),
    ]);
    // A newer read may have started while this one was in flight.
    if (sequence === readSequence.current) setSnapshot({ price, health, history, account: accountSnapshot });
  }, [client, account]);

  useEffect(() => {
    void refresh();
    return world.subscribe(() => void refresh());
  }, [world, refresh]);

  const enterDemo = useCallback((bonds?: bigint) => {
    const address = `demo-${randomSuffix()}`;
    world.faucet(address, bonds);
    setAccount(address);
    return address;
  }, [world]);

  const resetDemo = useCallback(() => {
    setSnapshot(null);
    setAccount(null);
    setWorld(new MockWorld());
  }, []);

  const value = useMemo<PotosiContextValue>(
    () => ({
      mode,
      client,
      account,
      snapshot,
      enterDemo,
      resetDemo,
      simulate: (operation) => client.simulate(operation),
      submit: (operation) => client.submit(operation),
      demo: mode === "mock" ? world : null,
    }),
    [mode, client, account, snapshot, enterDemo, resetDemo, world],
  );

  return <PotosiContext.Provider value={value}>{children}</PotosiContext.Provider>;
}

export function usePotosi(): PotosiContextValue {
  const value = useContext(PotosiContext);
  if (value === null) throw new Error("usePotosi must be used inside PotosiProvider");
  return value;
}
