# The next release: `delays-and-bounds`

What changes, how holders move, how to switch the live site, and what stops the switch.

**It is not deployed.** The live site runs the contracts in [`deployments/testnet.json`](../deployments/testnet.json). The current source builds the ones in [`deployments/next-release.json`](../deployments/next-release.json). `pnpm wasm:hashes` checks both, the first from the commit it was built from.

## What changes

| | On testnet now | This release |
|---|---|---|
| Changing the parameters, the reporter or the sources | At once | [Five days](parameters.md#the-delay) after it is announced on chain. It can be cancelled |
| What a change may set | Almost anything | Only values inside [bounds in the code](parameters.md#bounds-no-key-can-pass) |
| Replacing the admin of the price contract or the vault | Impossible | Proposed by the old one, accepted by the new one five days later |
| `redeem`, `redeem_from` | At the official value, whatever the market says | At the higher of the official value and the market. Refused when they disagree by more than 0.50% or too few sources answer |
| Getting bonds after the value fell | At the new, lower value | At the highest official value of [the last thirty days](price.md#thirty-days-of-memory) |
| Exchanging PTSI when `redeem` is refused | Not needed: `redeem` asks nobody | `exit`, a new function: it asks no source, and costs 0.50% more than the highest value of thirty days |
| `settle` | At the official value | At the lowest official value of thirty days |
| A stolen reporter key | Replaced at once | Its reports are stopped at once with `suspend_reporter`. A new reporter starts after five days |
| Sources needed for a price | Any number the admin chooses | More than half of the list, two at least |
| `sell` | At the official value | At the lower of the two, like `mint` |
| Sources that disagree | The median decides, however old its readings are | The newest reading has to agree with the official value too, or there is no price |
| Paying back more than is owed | Refused | Pays what is owed, and no more |
| Age of a price reading | Up to 2 hours | [Up to 12 hours](freshness.md) |
| Vault configuration | Fees up to 100%, any close delay | Fees up to 1%, a close delay of 1 to 7 days, other [bounds](parameters.md#bounds-no-key-can-pass) |

Of the default parameters, only `oracle_max_age_secs` changes, from 7,200 to 43,200. `repay` and `withdraw` without debt are as they were: they need no price source, and neither does `settle`.

PTSI, the bond and the stand-in sources keep their code. PTSI's admin has one power, naming the vault once, so it has nothing to delay.

It closes [S-14](security.md#s-14), [S-15](security.md#s-15), [S-5](security.md#s-5), [S-6](security.md#s-6) and [S-12](security.md#s-12), most of [S-10](security.md#s-10), and [S-16](security.md#s-16) and [S-19](security.md#s-19), found while it was reviewed. What a stolen key can still do is under each of them.

**What it costs holders.**

- `redeem` stops when the price sources fail or disagree. Before, it never did. `exit` takes its place, at 0.50% more. **The app has no button for `exit` yet:** it is called with the `stellar` CLI.
- After a fall of the official value, a redemption pays the value from before it for thirty days.
- Whoever repairs something, a source that broke for example, waits the same five days.

## Rehearsed

`pnpm release:rehearse` deploys the release on testnet with accounts made for the run, does a loan, shows one source disagreeing with two older ones, and tries both attacks. The recorded run, with every transaction: [evidence/release-rehearsal.txt](evidence/release-rehearsal.txt). The delay is a constant, so a change that comes into force after five days is shown by the contract tests, not on the network.

## For holders of the old vault

Nothing is moved for anybody. The old contracts cannot be upgraded or stopped from working, and go on as they are.

1. Repay what you owe in PTSI (`repay`), and take your bonds out (`withdraw`).
2. Redeem the PTSI you have left for bonds (`redeem`), while the old price sources are kept fresh or not: the old vault redeems at the official value.
3. Lock the bonds in the new vault.

The app shows one set of contracts, the new one after the switch. Until then it is the way out of the old one, so holders are told before. Afterwards the old vault is reached with the `stellar` CLI, at the address kept under `superseded` in `deployments/testnet.json`.

Old PTSI and new PTSI are different tokens. The old one does not repay debt in the new vault.

## Switching the live site

For the owner: it needs the identities `potosi-issuer`, `potosi-reporter` and `potosi-sources`. Do it in one sitting. The site keeps the old contracts until step 8.

1. **Check the source.** On a clean checkout of the merged branch: `pnpm verify`, `scripts/check-contracts.sh --long`, `pnpm wasm:hashes`.
2. **Tell the holders** of the old vault, and give them time to leave. `pnpm record:accounts` lists who used it.
3. **Deploy the price contract and its sources:** `scripts/deploy-price.sh --fresh --sources`. The sources then belong to `potosi-sources`, whose key the site holds. Moving them later takes five days.
4. **Deploy PTSI and the vault:** `scripts/deploy-vault.sh --fresh`. It records `"release": "delays-and-bounds"`, which makes the app show the new prices.
5. **Compare the hashes.** `price`, `ptsi` and `vault` in `deployments/testnet.json` must be those of `deployments/next-release.json`.
6. **Bring the repository in line:**
   - `lib/potosi/params.ts`: `LIVE_PARAMS` becomes `DEFAULT_PARAMS`.
   - `scripts/lib/wasm-hashes.ts`: empty `DEPLOYED_FROM`, and delete `deployments/next-release.json`.
   - `docs/claims.json`: the new addresses and hashes.
   - `docs/security.md` and the notes at the top of `price.md`, `vault.md` and `parameters.md`: deployed.
   - Remove `scripts/set-price-params.sh`, `scripts/handover-sources.ts` and `scripts/security-demo.ts`. They need functions the new contracts do not have, and refuse to run.
7. **Fill the records**, in this order:

   ```bash
   node scripts/report-nav.ts --once   # the real official value, and fresh sources
   pnpm markets:setup                  # a new pool and a new lending market for the new PTSI
   pnpm record:wasm                    # the code testnet runs
   pnpm record:judge-loan
   pnpm record:loan
   pnpm record:accounts
   pnpm proof --record
   pnpm accrual --offline              # says which page has to be written again
   pnpm readme:figures --update
   pnpm verify
   pnpm judge --live
   ```

8. **Publish** the site with the new `deployments/testnet.json`. Its two price keys stay the same: `POTOSI_SOURCES_SECRET` of `potosi-sources` and `POTOSI_REPORTER_SECRET` of `potosi-reporter`.
9. **One tap, five times**, on the live site and with a new browser profile each time: the account opens, dollars arrive, they are paid back and the bonds come out. Then `pnpm readme:figures --site` and `pnpm judge --live` again.

To go back, publish the site from the commit before step 8. The old contracts have not changed.

## What makes it a no-go

Any one of these:

- A failure in step 1, or a hash in step 5 that differs.
- An open finding of high severity in [security.md](security.md#open-findings) that this release is meant to close.
- A holder of the old vault, not the owner's own test account, who has not left or said that they know.
- An admin that is a single key, if anybody but the owner is to use the vault: [S-18](security.md#s-18).
- `mint_price` or `redeem_price` of the new price contract refused after step 7.
- `pnpm judge --live` not passing in full, or one of the five taps failing for a reason other than the network.
- For real bonds: no review by somebody outside the project. This release was reviewed only by its author's own tools.
