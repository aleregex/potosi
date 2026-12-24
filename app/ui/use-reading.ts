"use client";

import { useEffect, useRef, useState } from "react";
import { usePotosi } from "@/app/potosi-provider";
import type { PotosiClient } from "@/lib/potosi";

export interface Reading<T> {
  /** null until the first answer. After a failed refresh it is the previous one. */
  data: T | null;
  failed: boolean;
  busy: boolean;
  refresh: () => void;
}

/**
 * One reading through the client, after the page is up: once when the screen is
 * shown and again only when asked. Signing in or out does not repeat it.
 */
export function useReading<T>(read: (client: PotosiClient) => Promise<T>): Reading<T> {
  const { client, demo, readProblem } = usePotosi();
  const latest = useRef({ client, read });
  useEffect(() => {
    latest.current = { client, read };
  });
  const [state, setState] = useState<{ data: T | null; failed: boolean; busy: boolean }>({ data: null, failed: false, busy: true });
  const [turn, setTurn] = useState(0);
  const ready = client !== null;

  useEffect(() => {
    const { client, read } = latest.current;
    if (client === null) return;
    let cancelled = false;
    read(client).then(
      (data) => {
        if (!cancelled) setState({ data, failed: false, busy: false });
      },
      () => {
        if (!cancelled) setState((old) => ({ ...old, failed: true, busy: false }));
      },
    );
    return () => {
      cancelled = true;
    };
    // `demo` changes when the simulated world starts over.
  }, [ready, demo, turn]);

  return {
    ...state,
    // Without a client there is nothing to ask: the app itself did not load.
    failed: state.failed || (!ready && readProblem !== null),
    refresh: () => {
      setState((old) => ({ ...old, busy: true }));
      setTurn((value) => value + 1);
    },
  };
}
