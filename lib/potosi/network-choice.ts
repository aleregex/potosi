/**
 * Which network the visitor looks at. `NEXT_PUBLIC_POTOSI_MODE` says where the
 * app opens; with `NEXT_PUBLIC_POTOSI_MAINNET=on` the visitor can go to mainnet
 * and back, and this browser remembers it. Nothing else decides it.
 */
import type { Mode } from "./client";
import { resolveMode } from "./config";

export const NETWORK_KEY = "potosi.network";
const AGREED_KEY = "potosi.network.agreed";

/** Whether mainnet can be chosen in this build. Any other value than "on" is off. */
export const mainnetOn = (value: string | undefined = process.env.NEXT_PUBLIC_POTOSI_MAINNET): boolean => value === "on";

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // It lasts as long as the page.
  }
}

/** The choice of this page. Another tab that changes it does not change this one under the visitor's hands. */
let chosen: boolean | undefined;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());

/** The mode on screen now. Mainnet only where it is on: a remembered choice alone never gets there. */
export function activeMode(): Mode {
  if (!mainnetOn()) return resolveMode();
  chosen ??= read(NETWORK_KEY) === "mainnet";
  return chosen ? "mainnet" : resolveMode();
}

export function chooseMainnet(mainnet: boolean): void {
  if (mainnet && !mainnetOn()) return;
  chosen = mainnet;
  write(NETWORK_KEY, mainnet ? "mainnet" : null);
  if (!mainnet) document.documentElement.removeAttribute("data-network");
  changed();
}

/** Whether the warning about real money was accepted in this browser. */
export const agreedToMainnet = (): boolean => read(AGREED_KEY) === "yes";
export const agreeToMainnet = (): void => write(AGREED_KEY, "yes");

let left: boolean | undefined;

/** Whether this browser was left on mainnet and mainnet is off now. It is said in one visit: the choice is forgotten as soon as it is read. */
export function leftOnMainnet(): boolean {
  if (left === undefined) {
    left = !mainnetOn() && read(NETWORK_KEY) === "mainnet";
    if (left) write(NETWORK_KEY, null);
  }
  return left;
}

/** The visitor has read it. */
export function tellMainnetIsOff(): void {
  left = false;
  changed();
}

export function subscribeNetwork(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** For tests: as if the page was loaded again. */
export function reloadChoice(): void {
  chosen = undefined;
  left = undefined;
  changed();
}

/**
 * Runs in the head where mainnet is on: the page is made for the app's own
 * network, and what it says about test money must not be seen on mainnet, not
 * even until the scripts run (globals.css).
 */
export const NETWORK_SCRIPT = `(function(){try{if(localStorage.getItem("${NETWORK_KEY}")==="mainnet")document.documentElement.setAttribute("data-network","mainnet")}catch(e){}})()`;
