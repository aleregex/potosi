"use client";

import { useSyncExternalStore } from "react";
import { activeMode, resolveMode, subscribeNetwork, type Mode } from "@/lib/potosi";

/** The network on screen. On the server, and until the page runs, it is the app's own: the choice is in the browser. */
export const useActiveMode = (): Mode => useSyncExternalStore(subscribeNetwork, activeMode, () => resolveMode());
