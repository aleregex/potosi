# Reviews from outside, finding by finding

What people outside the project found when they read it, and what became of each finding. **None of these is an audit.** Each review is an issue that its author wrote and opened; their words are copied from it unchanged.

```bash
pnpm reviews:add --check   # reads each issue again and compares it with the record; needs a network, no account
pnpm judge                 # compares this page with the record, without a network
```

What each state means:

| State | What it says | Who gives it |
|---|---|---|
| open | True, or not answered yet, and not fixed | the project |
| fixed | A commit changed it, and a test shows it | the project |
| accepted | True, and it stays as it is, for the reason given | the project |
| not true today | It was true at the commit read, and is not now, for the reason given | the project |
| not true | It does not happen, for the reason given | the project |
| waiting for the contract release | It needs a change in the contracts, which the next release brings | the project |
| confirmed by the reviewer | The reviewer agrees with the answer | only a comment of theirs in the issue |

**When a finding counts as confirmed.** The author of the issue writes, in a comment of that issue, a line with the finding's id and the word "confirmed": `R1-2 confirmed`, or `Confirmed: R1-1, R1-2`. Beside them the line may hold only punctuation and the words "and", "is", "are", "fixed", "thanks" and "thank you": with any other word it counts for nothing, and somebody has to read it. Quoted lines, code and the comments of other people do not count. Neither does a comment from before the finding was last opened again, nor one on a finding still recorded as open or as waiting for the contract release. A finding that was never confirmed stays as the project left it.

How a review is recorded: [running.md](running.md#recording-a-review-from-outside). The rest of this page is written by `pnpm readme:figures` from [the record](evidence/reviews.json).

<!-- figure:reviews-status -->

## R1: dexalien

- **The issue:** [aleregex/potosi/issues/1](https://github.com/aleregex/potosi/issues/1), opened by `dexalien` on 2026-12-31
- **Relation to the author:** friend of the author, not part of the project
- **Paid for it:** no.
- **Commit read:** `3adf8349d8b740bd8c13cbe48c3b7a3d5e0bc9dc`. The reading and the contract tests were done on `448ce39`; `contracts/`, `services/` and the files of findings 1 and 3 to 6 are the same in both.
- **What they read:** `docs/security.md`; of the contracts, `vault/src` (`lib`, `math`, `freeze`, `external`, `agent`, `storage`, `admin`, `types`), `price/src` (`oracle` whole, `pricing` and `lib` in part), `ptsi/src/lib.rs`, `desk/src/lib.rs` and part of `bond/src/lib.rs`; `services/sponsor`; how the app sends, retries and charts (`lib/potosi/soroban/network.ts`, `lib/potosi/pending.ts`, `lib/potosi/growth.ts`, `app/first`).
- **What they ran:** on Linux with Node 22.24.0 and pnpm 10.23.0: `pnpm judge` (15 of 15), `pnpm test` (2,404 passed), `pnpm test:contracts` (602 passed, the 2 long ones skipped), `pnpm check:secrets` (nothing found). Nine test cases of my own for the app and two for the vault, below. The published site by hand as a guest on testnet: buying, borrowing, giving back, selling, swapping, two tabs, a lost answer, no network, and the six attacks of Break It.
- **What they did not cover:** `pnpm judge --live`, `pnpm proof`, `check-contracts.sh --long`, `pnpm mutants` and `pnpm test:e2e`; the build of the contracts against their recorded hashes; sign-in with Pollar, a wallet or a real passkey; a physical phone; the Helper screen; the price refresh, x402 and CCTP; the real USTRY contract. `docs/vault.md`, `docs/price.md` and `docs/parameters.md` were consulted and not read whole.
- **Time spent:** about an hour and a quarter of work by the AI agent, on 30 December 2026, the use of the site included.
- **Tools:** Claude Code (Claude Opus 5.6) read the code, ran the commands, used the site in Chrome and wrote this text. dexalien asked for the review.

10 findings: 0 fixed, 10 confirmed by the reviewer, 0 accepted, 0 open.

| Finding | Severity, as they wrote it | State | How to check it, or why |
|---|---|---|---|
| R1-1. Twenty well-formed requests a minute shut every visitor out of the fee sponsor | Medium. Nothing: no account, no signature, no key. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8265663185); before that, fixed, [`d8056a1`](https://github.com/aleregex/potosi/commit/d8056a1148251acfd9c168b874246be5279c0dc0) | `pnpm exec vitest run tests/unit/outside-sponsor.test.ts services/sponsor` runs `tests/unit/outside-sponsor.test.ts::ours: one address with accounts enough cannot use up the day: a visitor is served after it took all it could, minute after minute`. Fixed again after the reviewer did not confirm it. One address may now have 10 of the origin's 60 sponsored calls of a minute and 60 of the 500 of a day, so one sender with passkey accounts of its own no longer shuts the others out. Accepted, and written in docs/entry.md: six addresses still fill the minute and nine the day, because the day's total is what bounds the sponsor's loss. |
| R1-2. The app promises a day that S-2 does not give (S-2 is known; this is what it says to the borrower) | Medium. Nothing but PTSI for the debt, and a loan over the close line that was reported once before. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8262452905); before that, fixed, [`04e9420`](https://github.com/aleregex/potosi/commit/04e94209524396d09189874c52634614404bcd4f) | `cd contracts/vault && cargo test outside_an_owner` runs `contracts/vault/src/test/close.rs::outside_an_owner_who_gave_a_part_back_gets_a_new_day` |
| R1-3. A passkey account cannot use the emergency exit | Low. Nobody attacks: it needs a passkey account of the site's own kind, and the normal swap closed. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8246557380); before that, fixed, [`132e835`](https://github.com/aleregex/potosi/commit/132e835936200e1ed1aa362ee6f3b3b06472286b) | `pnpm exec vitest run tests/unit/outside-sponsor` runs `tests/unit/outside-sponsor.test.ts::which leaves the vault` |
| R1-4. After an unknown answer, "Try again" can send a second operation while the first can still go through | Low. Nobody: a connection that drops after the sponsor received the request, and a quick second press. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8246557380); before that, fixed, [`386ee80`](https://github.com/aleregex/potosi/commit/386ee80c67b88f859e7fa8d6bc81b40cf163f81a) | `pnpm exec vitest run tests/unit/outside-resend tests/unit/outside-sponsor-answer services/sponsor/chain` runs `tests/unit/outside-resend.test.tsx::outside review: a second press does not send again while the first can still be applied` |
| R1-5. Two tabs of one account can send with the same sequence number | Low. Nobody: the same account open in two tabs. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8246557380); before that, fixed, [`b082124`](https://github.com/aleregex/potosi/commit/b0821240378bed7878211bd3bf57ec8ba08f28ab) | `pnpm exec vitest run tests/unit/outside-two-tabs` runs `tests/unit/outside-two-tabs.test.ts::send one operation of an account at a time, and the second is told at once` |
| R1-6. After a swap or an emergency exit, the account's chart stops being the account's | Low. Nobody: one `redeem` or `exit`. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8246557380); before that, fixed, [`02e049b`](https://github.com/aleregex/potosi/commit/02e049baaa038c97206f6dfba8ccef9dce861de7) | `pnpm exec vitest run tests/unit/outside-growth` runs `tests/unit/outside-growth.test.ts::are followed for the owner of a loan that is closed and for whoever closes it` |
| R1-7. A minimal loan leaves a debt the app shows as $0.00 | Informational. A user's own key. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8246557380); before that, fixed, [`9c2d882`](https://github.com/aleregex/potosi/commit/9c2d882a63fdef39c94203d7b1d70ec845bc8af7) | `pnpm exec vitest run tests/unit/outside-cents` runs `tests/unit/outside-cents.test.tsx::outside review: money under the last decimal shown says so, and nothing else changes` |
| R1-8. The site sends no headers against framing | Informational. A page of the attacker's own that the visitor opens. I did not build an attack. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8246557380); before that, fixed, [`a4bcea2`](https://github.com/aleregex/potosi/commit/a4bcea29a4cf4fe6e3054ba516aab8270e138e5f) | `pnpm test:e2e tests/e2e/headers.spec.ts` runs `tests/e2e/headers.spec.ts::a page that frames the app shows nothing of it` |
| R1-9. A clean clone on Windows fails its own checks | Informational. Nobody. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8262452905); before that, fixed, [`bf11921`](https://github.com/aleregex/potosi/commit/bf11921a9294565207645b883ae503040a105839) | `pnpm exec vitest run tests/unit/windows-names.test.ts tests/unit/judge.test.ts tests/unit/mainnet-plan.test.ts` runs `tests/unit/windows-names.test.ts::a folder is linked in the way that needs no special right on Windows` |
| R1-10. `docs/security.md` says the app has no button for `exit` | Informational. Nobody. | confirmed by the reviewer, [in a comment](https://github.com/aleregex/potosi/issues/1#issuecomment-8246557380); before that, fixed, [`5b228a7`](https://github.com/aleregex/potosi/commit/5b228a7c3c06f36082091fd42eb839a4a9e8f5f0) | `pnpm exec vitest run tests/unit/security-doc` runs `tests/unit/security-doc.test.ts::says of the emergency exit what the app has` |

<!-- /figure -->
