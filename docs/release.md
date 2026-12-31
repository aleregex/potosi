# The release `delays-and-bounds`

What changed, how holders of the old vault leave, how the live site is switched, and what stops a switch.

**It is deployed**, on Stellar testnet, since 2026-12-30: the price contract with its sources, PTSI, the vault and the [desk](simulated.md#testnet) that sells test bonds. Their addresses are in [`deployments/testnet.json`](../deployments/testnet.json), and their transactions in [evidence.md](evidence.md#the-release-of-30-december). `pnpm wasm:hashes` builds them again: the price contract and the vault from the commit they were deployed from, because the source already has [the next release](#the-next-release). A copy of the app uses the contracts of the file it was built with, so the live site changes when it is [published again](#switching-the-live-site).

## What changed

| | Before | This release |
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

Of the default parameters, only `oracle_max_age_secs` changed, from 7,200 to 43,200. `repay` and `withdraw` without debt are as they were: they need no price source, and neither does `settle`.

PTSI, the bond and the stand-in sources keep their code. PTSI's admin has one power, naming the vault once, so it has nothing to delay.

It closes [S-14](security.md#s-14), [S-15](security.md#s-15), [S-5](security.md#s-5), [S-6](security.md#s-6) and [S-12](security.md#s-12), most of [S-10](security.md#s-10), and [S-16](security.md#s-16), [S-19](security.md#s-19) and [S-20](security.md#s-20), found while it was reviewed. What a stolen key can still do is under each of them.

**What it costs holders.**

- `redeem` stops when the price sources fail or disagree. Before, it never did. `exit` takes its place, at 0.50% more. In the app it is **Emergency exit**, in **Loan** while the prices fail, and is paid from the reserve. With a `target`, for when the reserve is empty, it is called with the `stellar` CLI. The fee sponsor pays for it too, so a passkey account can use it.
- After a fall of the official value, a redemption pays the value from before it for thirty days.
- Whoever repairs something, a source that broke for example, waits the same five days.

## Rehearsed

`pnpm release:rehearse` deploys the release on testnet with accounts made for the run, does a loan, shows one source disagreeing with two older ones, and tries both attacks. The recorded run, of 2026-12-28, with every transaction: [evidence/release-rehearsal.txt](evidence/release-rehearsal.txt). The delay is a constant, so a change that comes into force after five days is shown by the contract tests, not on the network.

## For holders of the old vault

Nothing was moved for anybody. The old contracts cannot be upgraded or stopped from working, and go on as they are, at [these addresses](#the-contracts-before).

1. Repay what you owe in PTSI (`repay`), and take your bonds out (`withdraw`).
2. Redeem the PTSI you have left for bonds (`redeem`), while the old vault's reserve has them. It asks no price source: the old vault redeems at the official value, which nobody updates any more.
3. Deposit the bonds in the new vault.

The app shows one set of contracts, so once the site is published with the new ones, the old vault is reached with the `stellar` CLI. Taking bonds out while something is still owed needs fresh sources, and nobody refreshes the old ones: repay in full first.

Old PTSI and new PTSI are different tokens. The old one does not repay debt in the new vault.

## The contracts before

| Contract | ID |
|---|---|
| Vault | [`CAHKIPKKND3FAHTXVU7YII23ASGWAK5TXG53B35UO4ZMEJT3N2GZFMIT`](https://stellar.expert/explorer/testnet/contract/CAHKIPKKND3FAHTXVU7YII23ASGWAK5TXG53B35UO4ZMEJT3N2GZFMIT) |
| PTSI | [`CC2PIQ2JL2KIJKLRG2BLWBA66IPSN5OPEDDP4UYWYUDZ6LM6Q53TIHKN`](https://stellar.expert/explorer/testnet/contract/CC2PIQ2JL2KIJKLRG2BLWBA66IPSN5OPEDDP4UYWYUDZ6LM6Q53TIHKN) |
| Price | [`CAMZWJNXU4IBIOBXMM4PNNDSLVVLGZQH72YQPNQGS6SUC64B5MCXF3NX`](https://stellar.expert/explorer/testnet/contract/CAMZWJNXU4IBIOBXMM4PNNDSLVVLGZQH72YQPNQGS6SUC64B5MCXF3NX) |
| Reflector stand-in | [`CBRO3B4VGH255VO5LXZZAX33QLSDGPTTICHKUZSZDQ3MFPLS47FT6LQZ`](https://stellar.expert/explorer/testnet/contract/CBRO3B4VGH255VO5LXZZAX33QLSDGPTTICHKUZSZDQ3MFPLS47FT6LQZ) |
| RedStone stand-in | [`CAAENWKXXUPEN6NYAQFHYTZNWAW2QEFJU66WRSOVH3MZ2FK23QC6CPTM`](https://stellar.expert/explorer/testnet/contract/CAAENWKXXUPEN6NYAQFHYTZNWAW2QEFJU66WRSOVH3MZ2FK23QC6CPTM) |
| Chainlink stand-in | [`CD5HLHDCNWWIEUCLLSNRMMCZTVWH4YUY74TMWWEEWNQEKCNDPMJK6QP7`](https://stellar.expert/explorer/testnet/contract/CD5HLHDCNWWIEUCLLSNRMMCZTVWH4YUY74TMWWEEWNQEKCNDPMJK6QP7) |

The vault and PTSI are also under `superseded` in `deployments/testnet.json`. The bond is the same for both sets.

## The next release

**It is in the source and not on testnet.** If it is not deployed, nothing on testnet changes: the source and its tests stay, and the pages that describe it say so.

| | On testnet | Next release |
|---|---|---|
| A bond with one price feed | Refused: a price needs two sources | Accepted up to 70%, inside [tighter bounds](parameters.md#a-bond-with-one-price-feed) |
| A clock of `close` on a loan that paid a part or added bonds | Goes on until nothing is owed, or somebody calls `close`, `mint`, `pay` or `withdraw` | Stops when the loan is surely under the line ([S-2](security.md#s-2)) |
| A report nobody acted on | Counts for ever | Counts for two days after the first one |

Only the code of the price contract and the vault changes. No default parameter, function, error or stored type does, so the app needs one constant, which is in the steps below. The vault fixes its price contract when it is created and PTSI accepts one vault, so it takes a new price contract, PTSI, vault, desk and pools. The sources would not need it, but the script that deploys the price contract deploys them too. [Verified source](registry.md#verified-source) is not in it.

**Rehearsed** with `pnpm one-feed:rehearse`, on testnet, with contracts and accounts of the run: [evidence/one-feed-rehearsal.txt](evidence/one-feed-rehearsal.txt). That run is also where the bond with one feed is shown. The app's own bond keeps its three sources.

**To deploy it**, follow [the list below](#switching-the-live-site), with these differences:

- **Step 1.** Before it, `pnpm one-feed:rehearse --skip-hours` on the merged commit. `pnpm wasm:hashes` still compares with the contracts of today.
- **Step 4.** The desk is already recorded, so it is `pnpm desk:deploy --send --fresh`.
- **Step 5 comes after two edits:** `DEPLOYED_FROM` back to `{}` with its test in `tests/unit/wasm-hashes.test.ts`, and the new addresses and hashes in `docs/claims.json`, where the comparison finds the hash of the sources.
- **Step 6.** `LIVE_REPORT_LIFE_SECS` in `lib/potosi/params.ts` goes from `null` to `2 * DAY`, so that the app stops counting an old report when the vault does; a test asks for it once `DEPLOYED_FROM` is empty. The simulation still keeps the clock of a loan that gave a part back, so it promises less than the vault gives. `LIVE_PARAMS` and the mark `delays-and-bounds` in `deployments/testnet.json` stay: the app reads the mark to know how these contracts sell and redeem, and that does not change. The new addresses also go in [evidence.md](evidence.md#the-release-of-30-december), [running.md](running.md#what-is-deployed-on-testnet), [registry.md](registry.md) and [the contracts before](#the-contracts-before). Every "not on testnet" and "not deployed" about this release goes: `git grep -n "the-next-release" -- docs` finds the pages.
- **Step 7.** Before `pnpm verify`, `pnpm one-feed:rehearse --record`, so that the record is of the deployed code. `pnpm release:rehearse` works again from here on, and until then it stops, because it refuses code that testnet does not run. The transaction after `--deploy` is the new vault's.
- **The loans recorded with a real passkey, wallet or Pollar** (`docs/evidence/real-runs.json`) are checked against the vault in `deployments/testnet.json`, so `pnpm judge` refuses the ones made before. Before `pnpm verify` in step 7, take them out of that file and correct what the README's template and [running.md](running.md#what-is-not-finished) say is recorded. After step 8, make the loan again on the site and record it with `pnpm real-run:record`.
- **Everybody's runs before it stop counting.** So it is done before anybody is sent the link, or not at all.

## Switching the live site

For the owner: it needs the identities `potosi-issuer`, `potosi-reporter` and `potosi-sources`. Do it in one sitting. The site keeps the old contracts until step 8. Steps 3 to 6 were done on 2026-12-30. The list stays for the next release, which has to say in `DEPLOYED_FROM` (`scripts/lib/wasm-hashes.ts`) from which commit the deployed contracts were built.

1. **Check the source.** On a clean checkout of the merged branch: `pnpm verify`, `scripts/check-contracts.sh --long`, `pnpm wasm:hashes`.
2. **Tell the holders** of the old vault, and give them time to leave. `pnpm record:accounts` lists who used it.
3. **Deploy the price contract and its sources:** `scripts/deploy-price.sh --fresh --sources`. The sources then belong to `potosi-sources`, whose key the site holds. Moving them later takes five days.
4. **Deploy PTSI and the vault:** `scripts/deploy-vault.sh --fresh`, and the desk for the new price contract with `pnpm desk:deploy --send`. The first records `"release": "delays-and-bounds"`, which makes the app show the new prices.
5. **Compare the hashes.** `pnpm wasm:hashes` must reproduce the ones now in `deployments/testnet.json`.
6. **Bring the repository in line:**
   - `lib/potosi/params.ts`: `LIVE_PARAMS` is `DEFAULT_PARAMS`.
   - `scripts/lib/wasm-hashes.ts`: `DEPLOYED_FROM` is empty.
   - `docs/claims.json`: the new addresses and hashes.
   - `docs/security.md` and the notes at the top of `price.md`, `vault.md` and `parameters.md`: deployed.
   - Scripts that need functions the new contracts do not have: removed.
   - `CHANGELOG.md`: a block for the deployment ([how](#tags-and-github-releases)).
7. **Fill the records**, in this order:

   ```bash
   node scripts/report-nav.ts --once   # the real official value, and fresh sources
   pnpm markets:setup                  # a new pool and a new lending market for the new PTSI
   pnpm record:wasm                    # the code testnet runs
   pnpm record:judge-loan
   pnpm record:loan
   pnpm record:accounts --deploy 5f7a3822eac2efb127d0edfdb26a4e56729934b27a1dd3ae10074bed3b109649   # the vault's deployment
   pnpm break-it --record              # the attacks on the new contracts
   pnpm proof --record
   pnpm accrual --offline              # says which page has to be written again
   pnpm coverage --only app            # needs every test of the app to pass, so after the records
   pnpm readme:figures --update
   pnpm verify
   pnpm judge --live
   ```

   The loan's transactions and date are also typed in [evidence.md](evidence.md#the-loan-that-pnpm-judge-decodes), `verification.md` and `simulated.md`: write the new ones there after `record:judge-loan`. The app does not build before `record:loan` and `record:accounts` name the new vault.

8. **Publish** the site with the new `deployments/testnet.json`. Its two price keys stay the same: `POTOSI_SOURCES_SECRET` of `potosi-sources` and `POTOSI_REPORTER_SECRET` of `potosi-reporter`.
9. **The whole path, five times**, on the live site and with a new browser profile each time: **Get 1,000 test bonds** in **Bonds**, **Borrow** in **Loan**, **Give back** all of it, and **Release my bonds** on that receipt. Then `pnpm readme:figures --site` and `pnpm judge --live` again.

To go back, publish the site from the commit before step 8. The old contracts have not changed.

## Tags and GitHub releases

Each block of [CHANGELOG.md](../CHANGELOG.md) can have a tag of the same name, `testnet-` and two digits, so that they sort. The tag goes on the commit the block names after "Recorded in", and the notes of the release are the block itself:

```bash
name=testnet-09
commit=64e7be6
git tag -a "$name" "$commit" -m "Contracts on Stellar testnet, $name"
git push origin "$name"
awk -v name="$name" '/^## /{on=($2==name);next} on' CHANGELOG.md |
  gh release create "$name" --verify-tag --title "$name" --notes-file -
```

After another deployment, add its entry at the end of `tests/unit/testnet-deployments.fixture.json` and its block at the top of the changelog. `tests/unit/changelog.test.ts` fails until both name the contracts of `deployments/testnet.json`.

## What makes it a no-go

Any one of these:

- A failure in step 1, or a hash in step 5 that is not reproduced.
- An open finding of high severity in [security.md](security.md#open-findings) that this release is meant to close.
- A holder of the old vault, not the owner's own test account, who has not left or said that they know.
- An admin that is a single key, if anybody but the owner is to use the vault: [S-18](security.md#s-18).
- `mint_price` or `redeem_price` of the new price contract refused after step 7.
- `pnpm judge --live` not passing in full, or one of the five taps failing for a reason other than the network.
- For real bonds: no review by somebody outside the project. This release was reviewed only by its author's own tools.
