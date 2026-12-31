## Scope

- **Commit read:** `3adf8349d8b740bd8c13cbe48c3b7a3d5e0bc9dc`. The reading and the contract tests were done on `448ce39`; `contracts/`, `services/` and the files of findings 1 and 3 to 6 are the same in both.
- **What I read:** `docs/security.md`; of the contracts, `vault/src` (`lib`, `math`, `freeze`, `external`, `agent`, `storage`, `admin`, `types`), `price/src` (`oracle` whole, `pricing` and `lib` in part), `ptsi/src/lib.rs`, `desk/src/lib.rs` and part of `bond/src/lib.rs`; `services/sponsor`; how the app sends, retries and charts (`lib/potosi/soroban/network.ts`, `lib/potosi/pending.ts`, `lib/potosi/growth.ts`, `app/first`).
- **What I ran:** on Linux with Node 22.24.0 and pnpm 10.23.0: `pnpm judge` (15 of 15), `pnpm test` (2,404 passed), `pnpm test:contracts` (602 passed, the 2 long ones skipped), `pnpm check:secrets` (nothing found). Nine test cases of my own for the app and two for the vault, below. The published site by hand as a guest on testnet: buying, borrowing, giving back, selling, swapping, two tabs, a lost answer, no network, and the six attacks of Break It.
- **What I did not cover:** `pnpm judge --live`, `pnpm proof`, `check-contracts.sh --long`, `pnpm mutants` and `pnpm test:e2e`; the build of the contracts against their recorded hashes; sign-in with Pollar, a wallet or a real passkey; a physical phone; the Helper screen; the price refresh, x402 and CCTP; the real USTRY contract. `docs/vault.md`, `docs/price.md` and `docs/parameters.md` were consulted and not read whole.
- **Time spent:** about an hour and a quarter of work by the AI agent, on 30 December 2026, the use of the site included.
- **Tools used, AI included:** Claude Code (Claude Opus 5.6) read the code, ran the commands, used the site in Chrome and wrote this text. dexalien asked for the review.

## About me

- **Relation to the author:** friend of the author, not part of the project.
- **Paid for this review (yes or no):** no.
- **I agree to be named in the repository as:** dexalien

## Findings

On the first question of the guide: I found no way for somebody without a privileged key to take another user's bonds or PTSI, or to create PTSI that the bonds do not cover.

### 1. Twenty well-formed requests a minute shut every visitor out of the fee sponsor

- **Severity, and what the attacker needs:** Medium. Nothing: no account, no signature, no key.
- **Where:** `services/sponsor/handler.ts:101-104`; `docs/entry.md:157`.
- **What happens:** a request is counted against the origin before the account is checked. A request that reads well but names a contract that is not a passkey account gets 422 and still uses one of the 20 a minute that all the visitors of the origin share. The `Origin` header can be written by any script, and the 20 can come from 20 addresses. Passkey accounts depend on the sponsor for every operation, giving back included. `docs/entry.md:157` says that "junk cannot use up the visitors' minute", which holds for requests refused on reading and not for these. Counts are per instance, so on the hosted site it affects the instance that receives them. No funds are lost.
- **How to see it:** ran, in a local test and not against the site. `sponsorHandler` with the documented limit of 20: 20 `deposit` calls for 20 different contracts from 20 addresses, all answered 422; then a real passkey account from another address gets 429. Test A below.
- **Fix I propose:** count against the origin only after `wasmHashOf` says it is a passkey account, and count the 422 in the bucket of its sender, as refusals on reading already are. That lookup should keep a limit of its own per address.

### 2. The app promises a day that S-2 does not give (S-2 is known; this is what it says to the borrower)

- **Severity, and what the attacker needs:** Medium. Nothing but PTSI for the debt, and a loan over the close line that was reported once before.
- **Where:** `contracts/vault/src/lib.rs:339-350` and `:615-617`; the texts in `lib/i18n/en.ts:150`, `:374-376`, `:528` and `:534`, and the same in the other languages.
- **What happens:** the texts say that bonds can be used only if the loan stays over the line "for {delay}". With an old clock running, it can be closed in the first minute of a second fall. It also happens to an owner who did what the app asks: gave part back and was healthy for a month. Taking more dollars or withdrawing under the line does clear the clock; giving part back or adding bonds, the two remedies, does not. No screen reads `over_limit_since`, so the owner cannot know that the clock is on.
- **How to see it:** ran in the vault's own test setup: a loan is reported, its owner gives a tenth back an hour later, and thirty days later the bond falls. The first `close` closes it. In the control, somebody calls `close` while the loan is healthy, and then the owner gets the whole day. Test B below. `close.rs::an_unnoticed_recovery_keeps_the_clock` shows the case of a price that recovers.
- **Fix I propose:** in the app, now: show when a clock is on, offer to clear it (`close` on a healthy loan does it, and anybody can call it) and correct the texts. In the next contract release: clear the clock in `repay` and `deposit` when there is a price and the loan ends under the line, without making either depend on a price.

### 3. A passkey account cannot use the emergency exit

- **Severity, and what the attacker needs:** Low. Nobody attacks: it needs a passkey account of the site's own kind, and the normal swap closed.
- **Where:** `services/sponsor/rules.ts:21-36`; the screen is `app/first/exit-sheet.tsx`.
- **What happens:** `exit` is the way out when the price sources fail (S-17). It is not among the calls the sponsor pays for, and a passkey account sends everything through the sponsor. `settle` is missing too. Such accounts are not offered to new visitors where Pollar is on, but the ones that exist keep working.
- **How to see it:** ran. `checkRequest` accepts `redeem` and `redeem_from`, and answers "The sponsor does not pay for this function." to `exit` and `settle`. Test A.
- **Fix I propose:** add `exit` and `settle` to the list, with a test that compares the list with every operation the app can send.

### 4. After an unknown answer, "Try again" can send a second operation while the first can still go through

- **Severity, and what the attacker needs:** Low. Nobody: a connection that drops after the sponsor received the request, and a quick second press.
- **Where:** `app/first/use-send.ts:61-69`; `lib/potosi/soroban/passkey/sponsor.ts` (`submit`).
- **What happens:** a dropped connection gives `Unconfirmed` at once. The next press looks whether the first operation changed the account; if it has not yet, it forgets it and sends again. The first one is still valid, and a passkey authorization has its own nonce, so both could be applied: twice the dollars borrowed, for example. A guest is protected by the sequence number.
- **How to see it:** ran for the hook: the second press calls the operation twice (test C). That both get applied on testnet was only read, not run.
- **Fix I propose:** while less than `PENDING_MS` has passed since `sentAt`, wait and look again, and do not send.

### 5. Two tabs of one account can send with the same sequence number

- **Severity, and what the attacker needs:** Low. Nobody: the same account open in two tabs.
- **Where:** `lib/potosi/soroban/network.ts:139` and `:341-349`.
- **What happens:** the guard that allows one transaction at a time lives in the memory of one tab. Both tabs read the same sequence number and one transaction cannot enter. Nothing is lost or duplicated, but the person waits over a minute and gets a network error for an operation that was fine.
- **How to see it:** seen on the published site: a swap of 20 PTSI and a supply of 100 PTSI sent together. The first went through and the second ended with "No answer" after more than a minute.
- **Fix I propose:** the Web Locks API (`navigator.locks`) with the account as the name, and the present guard where it does not exist.

### 6. After a swap or an emergency exit, the account's chart stops being the account's

- **Severity, and what the attacker needs:** Low. Nobody: one `redeem` or `exit`.
- **Where:** `lib/potosi/growth.ts:51`.
- **What happens:** `holdings()` adds up only `faucet`, `buy` and `sell`. The bonds received in a swap are missing, the sum does not match and the chart falls back to one single bond. An account with 120.78 bonds saw a gain of $0.0000.
- **How to see it:** seen on the published site, and ran against the simulated client: `growthIn` answers "yours" before and "one" after, for both operations. Test D.
- **Fix I propose:** count the bonds received in `redeem`, `redeem_from` and `exit`, and the ones taken from an account by `close` and by swaps against it, with a test for each kind of operation.

### 7. A minimal loan leaves a debt the app shows as $0.00

- **Severity, and what the attacker needs:** Informational. A user's own key.
- **Where:** `app/first/get-screen.tsx:108`.
- **What happens:** any amount above zero can be taken. With 0.0000001 owed, the account says that it owes $0.00 and uses 1% of its limit.
- **How to see it:** seen on the published site.
- **Fix I propose:** a minimum of one cent on the screen, and "less than $0.01" for what is smaller.

### 8. The site sends no headers against framing

- **Severity, and what the attacker needs:** Informational. A page of the attacker's own that the visitor opens. I did not build an attack.
- **Where:** `next.config.ts` has no `headers()`.
- **What happens:** the answer has HSTS and none of `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options` or `Referrer-Policy`. Another site can put the app in a frame. The guest key is in `localStorage`, as `docs/simulated.md` says, so a policy for scripts is worth having too.
- **How to see it:** ran: `curl -sI https://potosi-lemon.vercel.app/account`.
- **Fix I propose:** `frame-ancestors 'none'`, `nosniff` and `Referrer-Policy` first; a full policy for scripts after trying it with the wallets.

### 9. A clean clone on Windows fails its own checks

- **Severity, and what the attacker needs:** Informational. Nobody.
- **Where:** there is no `.gitattributes`; paths are compared with `/` in the records of `scripts/lib` and in `tests/unit`.
- **What happens:** at `448ce39`, with the usual `core.autocrlf=true`, `pnpm judge` passed 10 of 15 and says that a file "was edited by hand". With LF endings it passed 13 of 15, and 10 of the repository's own tests failed. In all 10 the names of files have `\`. On Linux everything passes. A reviewer on Windows would take it for a stale record.
- **How to see it:** ran both ways.
- **Fix I propose:** `* text=auto eol=lf` in `.gitattributes`, and names of files normalized to `/` where they are listed.

### 10. `docs/security.md` says the app has no button for `exit`

- **Severity, and what the attacker needs:** Informational. Nobody.
- **Where:** `docs/security.md:345`.
- **What happens:** it has one: `app/first/exit-sheet.tsx`, described in `docs/app.md:30`.
- **How to see it:** read.
- **Fix I propose:** correct the line, and say there which accounts can use it (finding 3).

## Checked, nothing found

- **Signatures (read):** every entry point of the vault that moves somebody's funds asks for that person's signature, or is one of those anybody may call. The helper reaches only topping up and giving back.
- **The token (read):** only the vault creates and destroys PTSI, it is named once, and holders cannot burn.
- **Price sources (read):** a malformed answer, a repeated source, an account in place of a contract and a minority of sources are handled.
- **Rounding (read):** the divisions I followed in `math.rs` round in favor of the vault.
- **Contract tests (ran):** 602 passed: vault 386, price 159, bond 28, desk 14, ptsi 12, test-oracle 3
- **Break It (ran on the site):** the six attacks were refused.
- **The app, as a guest (ran):** double click, network lost before sending, answer lost after sending and a corrupt pending record: no operation was duplicated or lost.
- **Sponsor (ran):** a request from another origin gets 403.
- **Secrets (ran):** none in the tracked files. The history was not scanned.

## Tests

In A, C and D, the cases of the findings fail today and should pass once fixed; the others are controls. B passes today, because it describes the present behavior.

To run A, C and D: `pnpm exec vitest run tests/unit/outside-`. To run B: `cargo test outside_` in `contracts/vault`.

<details><summary>Test A (findings 1 and 3): <code>tests/unit/outside-sponsor.test.ts</code></summary>

```ts
// @vitest-environment node
import { Address, StrKey, xdr } from "@stellar/stellar-sdk";
import { describe, expect, it } from "vitest";
import potosi from "../../deployments/testnet.json";
import { sponsorHandler } from "../../services/sponsor/handler.ts";
import { Meter } from "../../services/sponsor/limits.ts";
import { ACCOUNT_WASM, checkRequest } from "../../services/sponsor/rules.ts";

const VAULT = potosi.vault.contractId;
const contract = (fill: number) => StrKey.encodeContract(new Uint8Array(32).fill(fill));
function call(method: string, account: string) {
  const args = new xdr.InvokeContractArgs({ contractAddress: new Address(VAULT).toScAddress(), functionName: method, args: [new Address(account).toScVal()] });
  const entry = new xdr.SorobanAuthorizationEntry({
    credentials: xdr.SorobanCredentials.sorobanCredentialsAddress(new xdr.SorobanAddressCredentials({ address: new Address(account).toScAddress(), nonce: 1n, signatureExpirationLedger: 100, signature: xdr.ScVal.scvVoid() })),
    rootInvocation: new xdr.SorobanAuthorizedInvocation({ function: xdr.SorobanAuthorizedFunction.sorobanAuthorizedFunctionTypeContractFn(args), subInvocations: [] }),
  });
  return { func: xdr.HostFunction.hostFunctionTypeInvokeContract(args).toXdr("base64"), auth: [entry.toXdr("base64")] };
}
const answer = (method: string) => { try { return checkRequest(call(method, contract(7))).label; } catch (e) { return (e as Error).message; } };

describe("outside review: sponsor", () => {
  it.each(["redeem", "redeem_from", "exit", "settle"])("pays for %s, which leaves the vault", (method) => expect(answer(method)).toBe(method));

  it("a visitor is served after 20 unsigned requests from 20 other addresses", async () => {
    const real = contract(7);
    const handle = sponsorHandler({
      allows: () => true,
      meter: new Meter({ dailyPerAccount: 40, dailyTotal: 500, perMinute: 20 }),
      chain: { wasmHashOf: async (id: string) => (id === real ? ACCOUNT_WASM : null), send: async () => ({ hash: "aa", validUntil: 1 }) } as never,
    });
    const ask = (account: string, address: string) =>
      handle({ method: "POST", path: "/", origin: "https://app.test", address, body: (async function* () { yield new TextEncoder().encode(JSON.stringify(call("deposit", account))); })() });
    const junk = [];
    for (let i = 0; i < 20; i += 1) junk.push((await ask(contract(100 + i), `10.0.0.${i}`)).status);
    expect(new Set(junk)).toEqual(new Set([422]));
    expect(await ask(real, "192.0.2.1")).toMatchObject({ status: 200 });
  });
});
```

</details>

<details><summary>Test B (finding 2): <code>at the end of contracts/vault/src/test/close.rs</code></summary>

```rust
/// Outside review. The owner is reported, gives a tenth back an hour later and
/// is healthy for a month. Then the bond falls: is there a new day to react?
#[test]
fn outside_an_owner_who_gave_a_part_back_gets_no_new_day() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + HOUR);
    s.accept(Op::Repay, &user, LIMIT_1000 / 10);
    s.at(OVER + 30 * DAY);
    s.move_nav(9_400_000);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert_eq!(s.vault.position(&user).debt, 0, "closed by the first call");
}

/// Control: the same loan and the same fall, with the clock cleared by anybody
/// while it was healthy, gets its day.
#[test]
fn outside_a_clock_cleared_in_time_gives_the_day() {
    let s = Setup::new();
    let (caller, user) = reported(&s);
    s.at(OVER + HOUR);
    s.accept(Op::Repay, &user, LIMIT_1000 / 10);
    assert_eq!(s.close(&caller, &user), Ok(()));
    s.at(OVER + 30 * DAY);
    s.move_nav(9_400_000);
    assert_eq!(s.close(&caller, &user), Ok(()));
    assert!(s.vault.position(&user).debt > 0);
    s.reject_close(&caller, &user, Error::NotClosable);
}
```

</details>

<details><summary>Test C (finding 4): <code>tests/unit/outside-resend.test.tsx</code></summary>

```tsx
import { renderHook } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PotosiError } from "@/lib/potosi";
vi.mock("@/app/potosi-provider", () => ({ usePotosi: () => ({ mode: "testnet", settle: async () => {} }) }));
import { useSend } from "@/app/first/use-send";
it("outside review: a second press does not send again while the first can still be applied", async () => {
  localStorage.clear();
  const debt = 0n;
  const client = { position: async () => ({ collateral: 0n, debt, state: "active" }), balances: async () => ({ bond: 0n, ptsi: debt }), activityOf: async () => ({ items: [] }) };
  const visit = { client, account: { address: "CPASSKEY", balances: { bond: 0n, ptsi: 0n } }, statement: { kept: 0n, bonds: 0n, owed: 0n } } as never;
  const { result } = renderHook(() => useSend(visit));
  // The sponsor took it and the connection dropped: exactly what SponsorClient.submit throws.
  const act = vi.fn(async () => { throw new PotosiError("Unconfirmed"); });
  await result.current({ kind: "mint", amount: 100n }, act).catch(() => {});
  await result.current({ kind: "mint", amount: 100n }, act).catch(() => {});
  expect(act).toHaveBeenCalledTimes(1);
});
```

</details>

<details><summary>Test D (finding 6): <code>tests/unit/outside-growth.test.ts</code></summary>

```ts
import { describe, expect, it } from "vitest";
import { MockClient } from "../../lib/potosi/mock/client";
import { MockWorld } from "../../lib/potosi/mock/world";
import { growthIn } from "../../lib/potosi/growth";
import { DAY } from "../../lib/potosi/params";
import { SCALE } from "../../lib/potosi/units";
import { worthOf } from "../../lib/potosi/statement";
const ME = "visitor-1"; const u = (n: number) => BigInt(n) * SCALE;
describe("outside review: growth", () => {
  it.each(["none", "redeem", "exit"] as const)("draws the account's bonds after %s", async (kind) => {
    const world = new MockWorld();
    world.faucet(ME, u(1_000)); world.advance(2 * DAY);
    world.execute(ME, { kind: "sell", user: ME, bondAmount: u(500) });
    if (kind === "redeem") world.execute(ME, { kind, caller: ME, ptsiAmount: u(100) } as never);
    if (kind === "exit") world.execute(ME, { kind, caller: ME, ptsiAmount: u(100), target: null });
    world.advance(DAY);
    const c = new MockClient(world, ME);
    const [{ items }, history, price, { bond }, { collateral }] = await Promise.all([c.activityOf(ME), c.officialValues(), c.price(), c.balances(ME), c.position(ME)]);
    const bonds = bond + collateral; const of = { operations: items, bonds, value: worthOf(bonds, price) };
    expect(growthIn("all", of, history, price.accrual).of).toBe("yours");
  });
});
```

</details>


