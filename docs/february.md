# 22 February 2026, replayed

On 22 February 2026 one trade of a twentieth of a bond moved the market price of USTRY, a real tokenized bond, from
1.06 to 106.74 dollars. A lending pool on the same network used that price, and lent about 10.9 million dollars against
bonds worth about 162 thousand. This page says where each number comes from, what the replay does with them, and what it
does not show.

```bash
pnpm february             # read every number again from its source, then replay
pnpm february --offline   # only the replay, no network
```

The numbers are in [`evidence/february-2026.json`](evidence/february-2026.json), and nowhere else in the code. Mainnet
is only read: no key, nothing signed, nothing sent.

## The record

Times are UTC, on 22 February unless they say otherwise. All sources were read on 27 December 2026.

| Time | What happened | Value | Source |
|---|---|---|---|
| 20 Feb, 19:10 | Official value of the bond, the last in the history before the attack | 1.057808 | Issuer: [its page](https://etherfuse.com/products/stablebonds/ustry) |
| 00:10 | The market price feed | 1.0574237 | Chain: [`088fa7eb…`](https://stellar.expert/explorer/public/tx/088fa7ebdb8a452a6d8d8e34f3f6f968e4a92062498d5276bbedc69feae63fb4) |
| 00:10:21 | One trade: 0.0501003 bonds for 5.3475699 USDC | 106.7372830 | Chain: [`60fe039e…`](https://stellar.expert/explorer/public/tx/60fe039e96e88402d175c8de68e80651874ab125880dd384a1636914ba95bef1) |
| 00:15, 00:20 | The market price feed | 106.7372830 | Chain: [`56466ad6…`](https://stellar.expert/explorer/public/tx/56466ad66cd5c49a251b9f1c7c0cf6b1b2f62d121b58ff856e2b43673b22be51), [`a3749255…`](https://stellar.expert/explorer/public/tx/a37492555ca2d6c9803718665dba28b2f72a4236277c8dfcb36bf508880d96b3) |
| 00:20:50 | Loan 1, over 161.10 bonds | 14,000 USDC | Chain: [`01c2ba75…`](https://stellar.expert/explorer/public/tx/01c2ba7553c2e22d64adca8849a30f296c76fcd91f49a2eca383113d7d307b8b) |
| 00:22:09 | Loan 2, after locking 13,003.24 more | 1,000,196.70 USDC | Chain: [`ae721cac…`](https://stellar.expert/explorer/public/tx/ae721cacee382bdecac8d2c47286ecd42cb4711f658bb2aec7cba60dc64a31ff) |
| 00:24:27 | Loan 3, after locking 140,000 more | 61,249,278.31 XLM | Chain: [`3e81a3f7…`](https://stellar.expert/explorer/public/tx/3e81a3f7b6e17cc22d0a1f33e9dcf90e5664b125b9e61f108b8d2f082f2d4657) |
| 00:25 | The market price feed | 1.0612955 | Chain: [`1a94a8a3…`](https://stellar.expert/explorer/public/tx/1a94a8a3f03bdff595caef764404d3d2b6a1e05c1bd276a82d9d6122eedf37ca) |

The file also has the seven transactions that locked the bonds, and the price of XLM in the same feed at 00:20,
0.1609348, which turns the third loan into dollars.

Each entry of the file has the value, its time, the link, the day it was read and one of three states:

- `chain`: read from Stellar mainnet's history through Horizon. Anybody can read it again.
- `issuer`: published by the bond's issuer. There is no second source for it.
- `reported`: written in an article and not verified on chain. The replay does not use these.

### What could not be obtained

- **The official value on chain.** No official value of that day was found on the network: the feed this repository
  copies starts on 12 May 2026. The one used is the issuer's own history, read ten months later. That history has a few
  points a week and they move with the day the page is read, so `pnpm february` checks that the recorded value lies
  between the points around its date.
- **The reported loss.** Articles give different figures:
  [10.97 million dollars](https://rekt.news/yieldblox-rekt) and
  [10.2 million](https://www.halborn.com/blog/post/explained-the-yieldblox-hack-february-2026). Neither was reproduced.
  The three loans found on chain add up to 10,871,337.05 dollars, with XLM at the feed's price.
- **What was left of it.** The second of those articles reports that <!-- figure:february-reported-frozen -->$7.2 million<!-- /figure --> of the loss was frozen afterwards, in the
  accounts that held it. That is what an article says (`reported`): it was not checked on chain, and neither the loans
  nor the replay subtract it.
- **The statements of the people who ran the pool.** They were not read.

## The replay

Both rules get the same bonds, the same market price and the same three requests, at the times they were made.

**The naive rule** believes the market price, whatever it is: it lends while the debt stays under the limit at that
price. It is a model in one line (`naiveLenderLends`), written for this page. It is not the code of the pool or of any
other lender. Its limit is Potosí's own for that moment, so the price is the only difference between the two. It lends
what was asked, and what was asked was under the limit. So the total it lends is the record's own: it is not a loss that
the model found.

**Potosí's rule** is the one the contracts run. All three of its price sources report the recorded market price, as
if every one of them had been pushed.

| | Naive rule | Potosí |
|---|---|---|
| Loan 1: 14,000.00 | Lent | Refused, `NotEnoughOracles` (7) |
| Loan 2: 1,000,196.70 | Lent | Refused, `NotEnoughOracles` (7) |
| Loan 3: 9,857,140.35 | Lent | Refused, `NotEnoughOracles` (7) |
| Lent in all | 10,871,337.05 | 0.00 |
| Bonds at the official value | 162,034.25 | 162,034.25 |

A reading more than 5% from the official price is dropped. With all three dropped there is no price to lend at.

Two more cases are checked:

- **Only one of the three sources is pushed.** It is dropped, the price stays at 1.0578080, the limit is 141,150.48 and
  the rest is refused with `AboveLimit` (4).
- **Five minutes later**, with the feed's own reading of 00:25, 141,164.24 can be had again: the rule refuses the price,
  not the borrower.

It runs in three places, all from the same file:

| Where | How |
|---|---|
| The contracts | [`contracts/vault/src/test/february.rs`](../contracts/vault/src/test/february.rs) reads the file with `include_str!` and runs the vault and price contracts |
| The app's copy of the rules | `replayFebruary()` in [`lib/potosi/february.ts`](../lib/potosi/february.ts), pure and without a network |
| The screen | The sixth attack of [Break It](break-it.md), simulated and live on testnet |

The first two work the figures out separately and compare them with the `expected` block of the file, so a test fails if
they ever differ. A property test covers the general case, `a_market_price_too_far_above_the_official_value_issues_nothing`:
for any price above the official one by more than the allowed 0.5%, nothing is issued by `mint`, `pay` or `sell`.

## What it does not show

- It is a replay of recorded data on our contracts, not on the pool where it happened. It says nothing about that
  pool's code.
- It does not show that Potosí would have had that price. Its three sources on testnet are
  [stand-ins](simulated.md#testnet) that we write.
- **The refusal rests on trusting the official value**, and for that day it comes from the issuer's page, not from the
  chain. Somebody who does not trust that page cannot check it any other way.
- It relies on the official value being right. A wrong official value is a different attack. The report
  limits slow it down ([S-1](security.md#s-1)), and while the market contradicts it nothing is issued or, since
  [the release of 30 December 2026](release.md), redeemed ([S-14](security.md#s-14)).
- Refusing has a cost: while the sources are that far off, nobody gets dollars, honest or not. Paying back still works.
