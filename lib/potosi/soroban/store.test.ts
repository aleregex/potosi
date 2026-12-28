import { Keypair } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import { SessionStore, memoryStore } from "./store";

const VAULT = "vault";

describe("where the test account is kept", () => {
  it("is there again for another tab, and nothing else is", () => {
    const [browser, tab] = [memoryStore(), memoryStore()];
    const first = new SessionStore(tab, VAULT, browser);
    const keypair = Keypair.random();
    first.saveAccount(keypair, true);
    const other = new SessionStore(memoryStore(), VAULT, browser);
    expect(other.account()?.keypair.publicKey()).toBe(keypair.publicKey());
    expect(other.account()?.ready).toBe(true);
    // The key is written once, and not in the tab.
    expect(tab.getItem(`potosi.testnet.account.${VAULT}`)).toBeNull();
  });

  it("is found in the tab it was made in before accounts were kept for the browser", () => {
    const [browser, tab] = [memoryStore(), memoryStore()];
    const keypair = Keypair.random();
    new SessionStore(tab, VAULT).saveAccount(keypair, true);
    expect(new SessionStore(tab, VAULT, browser).account()?.keypair.publicKey()).toBe(keypair.publicKey());
  });

  it("is gone from both when it is left", () => {
    const [browser, tab] = [memoryStore(), memoryStore()];
    new SessionStore(tab, VAULT).saveAccount(Keypair.random(), true);
    const session = new SessionStore(tab, VAULT, browser);
    session.saveAccount(Keypair.random(), true);
    session.clear();
    expect(session.account()).toBeNull();
    expect(new SessionStore(tab, VAULT, browser).account()).toBeNull();
    expect(browser.getItem(`potosi.testnet.account.${VAULT}`)).toBeNull();
  });
});
