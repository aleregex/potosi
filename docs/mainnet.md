# A small run on mainnet

What it would take to run Potosí once on Stellar mainnet, with about 20 dollars and tight limits, and get the money back. **Nothing of Potosí is on mainnet, and the points below have to be settled first.** This page is the preparation. It is the third step of [the roadmap](roadmap.md#mainnet-small), which says what comes before it and after it.

No script in this repository sends a transaction to mainnet or takes a mainnet key. `pnpm mainnet:plan` reads mainnet and simulates; `pnpm mainnet:rehearse` does the whole list on testnet. The commands that send are written below for the owner to run by hand.

Figures were read on 2026-12-27. They move: run `pnpm mainnet:plan` again before spending anything.

## For the owner

### Do not start until these are settled

1. **There are two price feeds, and only one is independent.** [Details](#prices). A run needs both to answer, and a wrong official value has only one feed to contradict it.
2. **Who may hold the bond.** The issuer's terms exclude US persons, and its services exclude residents of more countries. [Details](#the-bond). Whoever signs has to be allowed, and whether a contract may hold the bond for others is a question for the issuer and a lawyer.
3. **The contracts are unaudited.**
4. **The fix for two stolen keys is new.** With the contracts before it, the price admin's key took nearly every bond ([S-15](security.md#s-15)) and the reporter's drained the reserve ([S-14](security.md#s-14)). The current source, which is what this run would deploy, closes both, and testnet runs it only since 2026-12-30 ([release.md](release.md)). Nobody outside the project has reviewed that fix.

The vault that can hold the real bond, which asks it `authorized` ([security.md](security.md#whose-freeze-counts)), is deployed on testnet and was rehearsed with a classic asset as the bond on 2026-12-27. Nothing is on mainnet.

### Money

At 0.1151 USDC per XLM:

| Account | Send | Of which |
|---|---:|---|
| admin | 121 XLM | 94.98 fees, 23.75 margin, 2.0 reserve |
| user | 3 XLM and 22 USDC | 0.42 fees, margin, 2.0 reserve; 20 USDC for bonds, 2 for the pool |
| reporter | 2 XLM | 0.01 fees, margin, 1.0 reserve |
| **Total** | **126 XLM + 22 USDC** | **about 36.5 USDC** |

| Comes back | Does not come back |
|---|---|
| About 21.98 of the 22 USDC at the quotes of 2026-12-27, and about 21.8 at [those of 2026-12-31](#the-bond), if the bond's price does not move | About 95 XLM of fees (11.0 USDC). 94.53 of them only for uploading the code |
| 5 XLM of reserves, when the accounts are closed | About 0.006 bonds: the vault's redemption fees, which stay in it |
| The XLM margin that was not used | 0.0001 PTSI, locked in the pool by the exchange |

If something goes badly wrong inside the vault, the most at risk is the bonds in it: 18 of them, about 19.50 USDC.

The fees are almost all for storing code. That price is at its minimum while the network holds under 2.00 GB of contract state; it held 1.81 GB. Above that it rises, up to ten times at 3 GB.

### Accounts to create

All new, used for nothing else, and none of them a testnet key.

| Account | Holds | What it can do |
|---|---|---|
| `main-admin` | 121 XLM | Deploys. Afterwards it is the admin of the price contract, PTSI and the vault, and needs 2 of 3 signatures |
| `main-signer-2`, `main-signer-3` | nothing; they are not even opened | Only sign for the admin. Keep them on two other devices |
| `main-user` | 3 XLM, 22 USDC | Buys the bond and uses the vault |
| `main-reporter` | 2 XLM | Reports the official value. In the run it also receives a payment |

### What to sign, in order

The [27 steps](#the-steps): seven to deploy, one for the 2-of-3, three to buy the bond, seven to use the vault, three to try the brakes, six to leave. Do them in one sitting, in the 12 hours after a new official value: after that the borrowing limit starts to fall.

## What runs where

| Piece | In the run |
|---|---|
| Price contract, PTSI, vault | New, on mainnet, from the current source |
| The bond | USTRY, bought with USDC |
| Price feeds | RedStone's and Reflector's mainnet contracts |
| PTSI/USDC pool | Soroswap on mainnet, 2 and 2. Optional: without it the run needs 2 USDC and 0.26 XLM less |
| Lending pool | Stays on testnet |
| The app, passkey accounts, the fee sponsor, the paid API, dollars from Ethereum, the helper | Stay on testnet. The app cannot select mainnet |

## The bond

USTRY is issued by Etherfuse from `GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC`. Its contract address is `CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR`. The flags, read from Horizon:

| Flag | Value | For the holder and for the vault |
|---|---|---|
| `auth_required` | false | Nobody has to be approved: an account opens a trustline and buys. A contract can hold it, and 81 did |
| `auth_revocable` | true | The issuer can freeze an account or the vault. A frozen vault cannot pay out bonds |
| `auth_clawback_enabled` | true | The issuer can take bonds back from anyone, the vault included |
| `auth_immutable` | false | The issuer can change these rules, for example start requiring approval |

What the vault does in each case is in [freeze.md](freeze.md). `pnpm mainnet:plan --check flags` fails if a flag changed.

**What the issuer's papers say** (read 2026-12-24; this is not legal advice):

- The [terms](https://api.etherfuse.com/legal/terms-and-conditions) make a holder declare that they are not a US person, forbid offers and sales in the US or to US persons for a year from issuance, and ask holders to pass that notice on to whoever they transfer to.
- The [legal questions page](https://etherfuse.com/legal/legal-qa) lists countries whose residents it does not serve, and asks customers who buy from or redeem with the issuer to identify themselves.
- Buying on an exchange needs no approval by the network. We found nothing in those papers about a contract holding the bond for several people. Ask before anyone but the owner uses the vault.

**Where to buy.** Quotes for 20 USDC:

| Venue | Bonds | Notes |
|---|---:|---|
| Stellar's own exchange | 18.4300503 | One operation, base fee. **The run uses this** |
| Aquarius pool `CCX2TYR4AQTPPMTZOIMP3YIBHAYLLSTXVP47PAGTL753PCQFSKV32MIA` | 18.4038121 | 0.30% fee; 1,015,012 bonds and 1,099,717 USDC in it, so 20 USDC move its price by about 0.002% |

Buying and selling back cost about 0.05% between the best offer and the best bid on 2026-12-27. **On 2026-12-31 it was about 0.8%**, with offers to buy near the official value for about 200 bonds in all. That is enough for the 18 of this run, and [not for a large sale](market.md#selling-instead). The same 20 USDC bought 18.3292856 bonds on the exchange that day and 18.3947044 in the pool.

## Prices

The price contract needs two readings that agree within 5% of the official value. On mainnet two contracts publish USTRY in the format it reads:

| Feed | Contract | Read | Notes |
|---|---|---|---|
| RedStone | `CBMGLKUQZVSAIL5CPDDAWSUY7MAKXISHMOZEVLMBUWBMFGHRJSR4WYRF` | 1.0848960, 4.6 h old | The issuer's official value. Written about every 12 hours; the longest silence seen was 21 hours |
| Reflector | `CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M` | 1.0834515, 0.1 h old | Trades on Stellar's exchange, every 5 minutes. In USDC, not in dollars |

Reflector's two other price contracts do not list USTRY. Nor does Chainlink's list of Stellar mainnet feeds. We found no third contract that does.

What follows from that:

- **RedStone's number is the one the reporter copies as the official value.** It cannot contradict it. The only independent check is Reflector's.
- **Either feed can stop minting and redemptions** by going silent or by reporting more than 0.5% away ([S-4](security.md#s-4)). Neither can gain by it: with two readings, PTSI is issued at the lower one and redeemed at the higher.
- **The age limit is 13 hours**, one more than the contracts' default. RedStone writes about every 12, so with the 2 hours of the first contracts its reading would be dropped most of the day ([freshness.md](freshness.md)). After a longer silence of RedStone minting and redemptions stop. Repaying and withdrawing what owes nothing still work.
- **USDC is taken as one dollar.** If it lost its peg, Reflector's price would move and minting would stop.

## Limits

| Setting | Run | Testnet | Can it be changed |
|---|---:|---:|---|
| `account_cap`, PTSI per account | 12 | 100,000 | **No.** Only by deploying another vault |
| `total_cap`, PTSI in total, debt plus sold | 15 | 10,000,000 | **No** |
| `oracle_max_age_secs` | 46,800 | 7,200 | Yes, `propose_rules` by the price admin, in force five days later |
| Everything else | as on testnet | | Fees and close rules no; price rules yes |

The exact values are in [`scripts/mainnet/steps.ts`](../scripts/mainnet/steps.ts). The caps limit PTSI, not bonds: **nothing stops somebody from depositing more bonds than they need.** The contract is public, so any address can use what is left of the total cap.

## Keys

| Power | Who | Signatures |
|---|---|---|
| `pause`, `unpause`, `set_exit_only`, `write_off_loss`, `release_position` | vault admin | 2 of 3 |
| `propose_rules`, `cancel_rules`: the parameters, the reporter and the sources, five days later | price admin | 2 of 3 |
| `propose_admin`, `cancel_admin` | the admin of each of the two contracts | 2 of 3 |
| `accept_admin`, five days after the proposal | the new admin | the new account's |
| `set_vault` in PTSI, once | PTSI admin | 1, before the 2-of-3 is set |
| `report_nav` | reporter | 1. No value is more than 1% away from another of the last 24 hours |
| Its own position, `set_agent` | each user | that user's |

The reporter has its own account on purpose. The contracts also accept one address as admin and reporter (tried on testnet on 2026-12-27, `pnpm mainnet:rehearse --one-key`), but then that account's 2 of 3 applies to `report_nav` as well: every new official value would need two signatures.

One account is the admin of the three contracts, to save fees. Its signers can be changed, and the vault and the price contract can be given another admin, five days after announcing it. Losing two of the three keys still means that nobody can pause, book a loss or change a rule again. No function gives the admin bonds or PTSI. What it can do with the price rules is announced five days ahead ([S-15](security.md#s-15)): during the run, read `pending_rules` and `pending_admin` once a day. No single device should hold two of its keys.

## If something goes wrong

1. **Stop new money: `set_exit_only --on true`**, 2 of 3. It refuses `deposit`, `mint`, `pay` and `sell`. `pause` is the lighter one: it stops only `mint`, `pay` and `sell`. Both were rehearsed.
2. **Leave**, in this order: take the liquidity out of the pool, gather the PTSI, `repay`, `withdraw`, `redeem` what is left, sell the bonds. None of it needs the admin, and neither brake stops it. `redeem` needs both feeds to agree; the rest does not, once the loan is repaid. If debt remains that no PTSI can repay, `settle` pays it with locked bonds.
3. **Reporter's key stolen**: call `suspend_reporter()` first, 2 of 3. It stops the stolen key at once. Then `propose_rules` with another reporter, who starts five days later. Until somebody suspends it, the stolen key cannot take bonds ([S-14](security.md#s-14)), but it can stop minting and redemptions by moving the value away from the market.
4. **A feed lies or dies**: minting and redemptions stop by themselves. `propose_rules` replaces it in five days, if there is something to replace it with.
5. **The issuer freezes the user**: only `repay` works. **Freezes the vault**: bonds cannot leave until it is unfrozen. **Takes bonds**: withdrawals stop until the loss is booked; `sync_freeze` on the frozen holder first, then `write_off_loss` ([freeze.md](freeze.md#what-the-operator-should-do-after-a-clawback)).
6. **A bug in the vault**: exit-only and leave. The contracts cannot be upgraded.

**Who is told.** In this run the owner is the only user. Before anyone else takes part, they need to know the limits, that there is no audit, that the issuer can freeze and take back, and where a stop will be announced. The [issuer monitor](issuer-monitor.md) watches testnet only: during the run, repeat `pnpm mainnet:plan --check flags` and look at `health` by hand.

## Risks still open

From [security.md](security.md), said for real money. S-1, S-3, S-5, S-6, S-12, S-14 and S-15 are fixed in the current source, which is what would be deployed.

| Risk | In this run |
|---|---|
| No audit | A bug can lose all the bonds in the vault: about 19.50 USDC |
| [S-15](security.md#s-15) the price admin's key | Fixed in this source. What it can still do takes effect five days after it is announced, longer than the run. Here it also needs 2 of 3 signatures |
| [S-2](security.md#s-2) old close clock | Cannot matter if the user keeps the debt well under 92%. Here it is about 58% |
| [S-4](security.md#s-4) one feed stops minting, closing and `redeem` | Permanent here, since there are only two. Repaying, withdrawing and `exit` still work |
| [S-5](security.md#s-5) silent reporter | Fixed in this source |
| [S-7](security.md#s-7), [S-8](security.md#s-8) exit-only and freezes against closing | Only with a position over 92% |
| [S-9](security.md#s-9) one party fills the cap | Likely if somebody finds the contract: 15 PTSI is little. It would only block the run |
| [S-10](security.md#s-10) bad settings accepted | Read every setting back after deploying |
| [S-11](security.md#s-11) a frozen account can unfreeze itself, and leave a clawback for others to pay | Nothing: the owner is the only user |
| [S-12](security.md#s-12) dust blocks a full repayment | Fixed in this source: more than the debt pays the debt |
| [S-13](security.md#s-13) dust blocks a full `settle` | Only if debt remains that no PTSI can repay. The settlement goes through, and with fresh data all but a few millionths can leave |
| [S-14](security.md#s-14) a stolen reporter key | Fixed in this source: it takes no bonds. It can stop minting and redemptions for the rest of the run |
| Reproducible build | The vault gives another hash on Linux. Upload from the machine that was tested |
| Storage expires | An entry nobody touches for about 120 days is archived. Bringing it back costs a fee, not the money. Do not leave funds in |

## The steps

Everything below is for the owner, by hand, one line at a time. If a check fails, stop.

### Before

```bash
pnpm check:contracts        # builds and tests the Wasm
pnpm mainnet:rehearse       # must end well
```

`pnpm mainnet:plan` prints a `BLOCKED` line until a rehearsal with a classic asset as the bond has been recorded.

Keys, in the system's keychain. Write each phrase on paper. The two extra signers are made on their own devices, and only their public addresses come here.

```bash
stellar keys generate main-admin --secure-store
stellar keys generate main-user --secure-store
stellar keys generate main-reporter --secure-store
```

Send the XLM from an exchange or a wallet, first 2 XLM to each as a trial and then the rest. Then:

```bash
pnpm mainnet:plan --admin <G...> --user <G...> --reporter <G...>

NET=(--rpc-url https://mainnet.sorobanrpc.com --network-passphrase "Public Global Stellar Network ; September 2015")
SIGNER_2=<G...>
SIGNER_3=<G...>
ADMIN=$(stellar keys public-key main-admin)
ME=$(stellar keys public-key main-user)
REPORTER=$(stellar keys public-key main-reporter)
BOND=CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR
BOND_ASSET=USTRY:GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC
USDC=CCW67TSZV3SSS2HXMBQ5JFGCKJNXKZM7UQUWUZPUTHXSTZLEO7SJMI75
USDC_ASSET=USDC:GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN
REDSTONE=CBMGLKUQZVSAIL5CPDDAWSUY7MAKXISHMOZEVLMBUWBMFGHRJSR4WYRF
REFLECTOR=CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M
ROUTER=CAG5LRYQ5JVEUI5TEID72EYOVX44TTUJT5BQR2J6J77FH65PCCFAJDDH
WASM=target/wasm32v1-none/release
```

Amounts have 7 decimals: `10000000` is 1. A command with `--send=no` only reads. Any other sends at once, so read it twice.

### 1 to 3. Upload the code

```bash
shasum -a 256 contracts/{price,ptsi,vault}/$WASM/potosi_*.wasm   # before: the hashes of the rehearsal
stellar contract upload --source-account main-admin "${NET[@]}" --optimize=false --wasm contracts/price/$WASM/potosi_price.wasm
stellar contract upload --source-account main-admin "${NET[@]}" --optimize=false --wasm contracts/ptsi/$WASM/potosi_ptsi.wasm
stellar contract upload --source-account main-admin "${NET[@]}" --optimize=false --wasm contracts/vault/$WASM/potosi_vault.wasm
```

After each: the hash it prints is the one `shasum` gave. Keep them as `PRICE_HASH`, `PTSI_HASH` and `VAULT_HASH`. This is 99% of the fees: it is the last moment to stop cheaply.

### 4 to 7. Deploy

Before: `pnpm mainnet:plan` prints the official value and its time, on the line `official`. The `stellar` CLI cannot print that feed's answer.

```bash
NAV=<the number after --nav>
AT=<the number after --timestamp>

PRICE=$(stellar contract deploy --wasm-hash $PRICE_HASH --source-account main-admin "${NET[@]}" -- \
  --admin $ADMIN --reporter $REPORTER --oracles "[\"$REDSTONE\",\"$REFLECTOR\"]" --asset "{\"Stellar\":\"$BOND\"}" \
  --nav $NAV --timestamp $AT \
  --params '{"ltv_fresh_bps":9000,"ltv_aged_bps":8000,"fresh_secs":43200,"aged_secs":259200,"pause_secs":345600,"max_deviation_bps":50,"accrual_rate_per_day":"800","accrual_cap_secs":604800,"oracle_max_age_secs":46800,"oracle_range_bps":500,"min_oracles":2,"max_nav_jump_bps":100,"min_report_gap_secs":3600}')
stellar contract invoke --id $PRICE --source-account main-admin "${NET[@]}" --send=no -- mint_price

PTSI=$(stellar contract deploy --wasm-hash $PTSI_HASH --source-account main-admin "${NET[@]}" -- --admin $ADMIN)

VAULT=$(stellar contract deploy --wasm-hash $VAULT_HASH --source-account main-admin "${NET[@]}" -- \
  --admin $ADMIN --bond $BOND --ptsi $PTSI --price $PRICE \
  --config '{"account_cap":"120000000","total_cap":"150000000","sell_fee_bps":20,"redeem_fee_bps":10,"redeem_from_min_ltv_bps":8000,"close_ltv_bps":9200,"close_bonus_bps":200,"close_delay_secs":86400}')
stellar contract invoke --id $VAULT --source-account main-admin "${NET[@]}" --send=no -- config
stellar contract invoke --id $VAULT --source-account main-admin "${NET[@]}" --send=no -- contracts

stellar contract invoke --id $PTSI --source-account main-admin "${NET[@]}" -- set_vault --vault $VAULT
stellar contract invoke --id $PTSI --source-account main-admin "${NET[@]}" --send=no -- vault
```

After: `mint_price` is close to `NAV`, never far above it. `config` shows both caps, and `contracts` the bond, PTSI and price addresses above. `vault` answers the vault. **Check `config` and `contracts` before `set_vault`: it works once.** Write the three addresses down.

### 8. Two of three signatures

Before: both extra signers have signed something with their key, so you know it works. A mistake here locks the admin out for good.

```bash
stellar tx new set-options --source-account main-admin "${NET[@]}" --build-only --fee 200 --signer $SIGNER_2 --signer-weight 1 \
  | stellar tx op add set-options --source-account main-admin "${NET[@]}" --signer $SIGNER_3 --signer-weight 1 \
      --low-threshold 2 --med-threshold 2 --high-threshold 2 > multisig.xdr
stellar tx decode --input single-base64 --output json-formatted < multisig.xdr
stellar tx sign --sign-with-key main-admin "${NET[@]}" < multisig.xdr | stellar tx send "${NET[@]}"
curl -s https://horizon.stellar.org/accounts/$ADMIN | grep -E -A4 '"thresholds"|"weight"'
```

After: three signers of weight 1 and three thresholds of 2.

### 9 to 11. Buy the bond

Before: `pnpm mainnet:plan` for the price of the moment. `--dest-min` is what the plan quotes less 0.5%.

```bash
stellar tx new change-trust --source-account main-user "${NET[@]}" --line $USDC_ASSET
# now send the 22 USDC to main-user, 1 first
stellar tx new change-trust --source-account main-user "${NET[@]}" --line $BOND_ASSET
stellar tx new path-payment-strict-send --source-account main-user "${NET[@]}" \
  --send-asset $USDC_ASSET --send-amount 200000000 --destination $ME --dest-asset $BOND_ASSET --dest-min 183379000
stellar contract invoke --id $BOND --source-account main-user "${NET[@]}" --send=no -- balance --id $ME
```

After: at least 18.3 bonds. If fewer than 18, lower the second deposit by the difference.

### 12 to 18. Use the vault

```bash
stellar contract invoke --id $VAULT --source-account main-user "${NET[@]}" -- deposit --user $ME --amount 10000000
stellar contract invoke --id $VAULT --source-account main-user "${NET[@]}" --send=no -- position --user $ME
stellar contract invoke --id $VAULT --source-account main-user "${NET[@]}" --send=no -- health
```

After the first deposit, of 1 bond: `collateral` is `10000000`, and `health` shows the same bonds held as expected. **Withdraw it once before going on**, so that the way out is proven with 1 dollar, and deposit it again:

```bash
stellar contract invoke --id $VAULT --source-account main-user "${NET[@]}" -- withdraw --user $ME --amount 10000000
stellar contract invoke --id $VAULT --source-account main-user "${NET[@]}" -- deposit --user $ME --amount 10000000
```

Then the rest:

```bash
stellar contract invoke --id $VAULT --source-account main-user "${NET[@]}" -- deposit --user $ME --amount 150000000
stellar contract invoke --id $VAULT --source-account main-user "${NET[@]}" -- sell --user $ME --bond_amount 20000000
stellar contract invoke --id $VAULT --source-account main-user "${NET[@]}" -- mint --user $ME --amount 80000000
stellar contract invoke --id $VAULT --source-account main-user "${NET[@]}" -- pay --user $ME --to $REPORTER --amount 20000000
stellar contract invoke --id $ROUTER --source-account main-user "${NET[@]}" -- add_liquidity --token_a $PTSI --token_b $USDC \
  --amount_a_desired 20000000 --amount_b_desired 20000000 --amount_a_min 20000000 --amount_b_min 20000000 \
  --to $ME --deadline $(($(date +%s) + 600))
stellar contract invoke --id $VAULT --source-account main-user "${NET[@]}" -- redeem --caller $ME --ptsi_amount 10000000
```

After each: `position` and `totals`. At the end `debt` is `100000000` and `collateral` `160000000`.

### 19 to 21. Try the brakes

The admin needs two signatures, so the transaction is built, simulated, signed twice and sent. It is valid only until the admin sends another.

```bash
stellar contract invoke --id $VAULT --source-account main-admin "${NET[@]}" --build-only -- pause > call.xdr
stellar tx simulate --source-account main-admin "${NET[@]}" < call.xdr > ready.xdr
stellar tx sign --sign-with-key main-admin "${NET[@]}" < ready.xdr > once.xdr
# on the second device, which gets once.xdr and gives back twice.xdr:
stellar tx sign --sign-with-key main-signer-2 "${NET[@]}" < once.xdr > twice.xdr
stellar tx send "${NET[@]}" < twice.xdr
stellar contract invoke --id $VAULT --source-account main-user "${NET[@]}" --send=no -- paused
```

The same with `unpause`, and then with `set_exit_only --on true`. After: `paused` answers `true`, then `false`; `exit_only` answers `true`, and a `deposit` with `--send=no` fails with error 308.

### 22 to 27. Leave

```bash
PAIR=$(stellar contract invoke --id $ROUTER --source-account main-user "${NET[@]}" --send=no -- router_pair_for --token_a $PTSI --token_b $USDC | tr -d '"')
stellar contract invoke --id $PAIR --source-account main-user "${NET[@]}" --send=no -- balance --id $ME
stellar contract invoke --id $ROUTER --source-account main-user "${NET[@]}" -- remove_liquidity --token_a $PTSI --token_b $USDC \
  --liquidity <that balance> --amount_a_min 19800000 --amount_b_min 19800000 --to $ME --deadline $(($(date +%s) + 600))
stellar contract invoke --id $PTSI --source-account main-reporter "${NET[@]}" -- transfer --from $REPORTER --to $ME --amount 20000000
stellar contract invoke --id $VAULT --source-account main-user "${NET[@]}" -- repay --user $ME --amount 100000000
stellar contract invoke --id $VAULT --source-account main-user "${NET[@]}" -- withdraw --user $ME --amount 160000000
stellar contract invoke --id $PTSI --source-account main-user "${NET[@]}" --send=no -- balance --account $ME
stellar contract invoke --id $VAULT --source-account main-user "${NET[@]}" -- redeem --caller $ME --ptsi_amount <that balance>
stellar contract invoke --id $BOND --source-account main-user "${NET[@]}" --send=no -- balance --id $ME
stellar tx new path-payment-strict-send --source-account main-user "${NET[@]}" \
  --send-asset $BOND_ASSET --send-amount <that balance> --destination $ME --dest-asset $USDC_ASSET --dest-min 198000000
```

If somebody traded in the pool, its two amounts changed: lower the minimums, and buy back the PTSI that is missing before `repay`. After: `totals` shows `debt` and `collateral` at `0`, and the user holds about 21.98 USDC.

**Closing the accounts.** Send the USDC out, then remove both trustlines with `change-trust ... --limit 0`, and give the remaining XLM back with `stellar tx new account-merge --source-account main-user "${NET[@]}" --account <your wallet>`. The same for the reporter. **Leave the admin for last**, when nobody has anything in the vault: without it nobody can pause or book a loss. An exchange address that needs a memo is not a place to merge into.

## The rehearsal

`pnpm mainnet:rehearse` does the same list on testnet with throwaway accounts, contracts of its own and the limits above. It refuses to run if the network is not testnet. The last recorded run is [mainnet-rehearsal.txt](evidence/mainnet-rehearsal.txt), of 2026-12-27.

It showed: every step of the list with a classic asset as the bond, from the first deposit to the last sale; one signature refused where two are needed; both caps; minting refused while paused and deposits in exit-only; every way out working in exit-only; and 18.4239620 of 18.4300503 bonds back.

It did not show:

- **The real feeds, exchange offers and pool.** The feeds were stand-ins with mainnet's values and times. The issuer of the test tokens made the offers.
- **A second `report_nav`**, which has to wait an hour, a silent feed, and a freeze during the run.
- **The extra withdrawal and deposit of 1 bond** recommended in steps 12 to 18, and closing the accounts. Those should cost under 0.1 XLM, an estimate; the margin covers it.

## What was simulated and what was estimated

| Figure | How |
|---|---|
| The three uploads, 94.53 XLM | Simulated on mainnet with the Wasm of the rehearsal |
| Every other contract call, 0.87 XLM | Estimated. They cannot be simulated where the contracts do not exist. It is testnet's real fee with the storage part recalculated: mainnet keeps new entries for 120 days, testnet for 7 |
| Classic operations | The network's base fee, 100 stroops each |
| Margin | 25% of the fees, for changes between now and then |
| Bonds for 20 USDC, price of XLM | Quotes from Horizon at that moment |
