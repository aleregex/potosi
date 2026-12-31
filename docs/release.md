# The release `delays-and-bounds`

What changed, how holders of the old vault leave, how the live site is switched, and what stops a switch.

**It is deployed**, on Stellar testnet, since 2026-12-30: the price contract with its sources, PTSI, the vault and the [desk](simulated.md#testnet) that sells test bonds. On 2026-12-31 it was [deployed a second time](#the-second-deployment), with two changes. The addresses are in [`deployments/testnet.json`](../deployments/testnet.json), and their transactions in [evidence.md](evidence.md#the-release-of-31-december). `pnpm wasm:hashes` builds them again from this source. A copy of the app uses the contracts of the file it was built with, so the live site changes when it is [published again](#switching-the-live-site).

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
2. Exchange the PTSI you have left for bonds, while the old vault's reserve has them. In the vault of 2026-12-30, with `exit`: it asks no price source and costs 0.50% more, and `redeem` is refused because nobody refreshes its sources. In the one before it, with `redeem`, at the official value, which nobody updates any more.
3. Deposit the bonds in the new vault.

The app shows one set of contracts, so once the site is published with the new ones, the old vault is reached with the `stellar` CLI. Taking bonds out while something is still owed needs fresh sources, and nobody refreshes the old ones: repay in full first.

Old PTSI and new PTSI are different tokens. The old one does not repay debt in the new vault.

## The contracts before

**From 2026-12-30 to 2026-12-31**, built from commit `64e7be6`:

| Contract | ID |
|---|---|
| Vault | [`CAYS4C5DUV645DKXAOUDFONPSWOSJBABYGLW46PF2LEFRLYFFPILZUKK`](https://stellar.expert/explorer/testnet/contract/CAYS4C5DUV645DKXAOUDFONPSWOSJBABYGLW46PF2LEFRLYFFPILZUKK) |
| PTSI | [`CDBM5FTPZBIB3Y3THBELBFF2RGAWUSJSLVLAV3OP5VCHZNCQJ5OH3ISK`](https://stellar.expert/explorer/testnet/contract/CDBM5FTPZBIB3Y3THBELBFF2RGAWUSJSLVLAV3OP5VCHZNCQJ5OH3ISK) |
| Price | [`CDUBSHKISQTNHVLXVHGUIV4WECR4Q62ONZQV2BQ3SUWVF6JM6MYAKB2C`](https://stellar.expert/explorer/testnet/contract/CDUBSHKISQTNHVLXVHGUIV4WECR4Q62ONZQV2BQ3SUWVF6JM6MYAKB2C) |
| Reflector stand-in | [`CD6J6LT6TCPLODGLEYLQCHWSIEXOSIYRNSVXIUGJVXLTMHRYIMAHY7LE`](https://stellar.expert/explorer/testnet/contract/CD6J6LT6TCPLODGLEYLQCHWSIEXOSIYRNSVXIUGJVXLTMHRYIMAHY7LE) |
| RedStone stand-in | [`CATPSDYHRS7ZPTIALRLOFOC44UVNEAAG5THXSJHFCSZASRVRE5SMGM3D`](https://stellar.expert/explorer/testnet/contract/CATPSDYHRS7ZPTIALRLOFOC44UVNEAAG5THXSJHFCSZASRVRE5SMGM3D) |
| Chainlink stand-in | [`CDFYBQYEWD3PTMY33D2JEUSL3SOYL3ROSEKXLMSV2K567A3I2RBDHDHM`](https://stellar.expert/explorer/testnet/contract/CDFYBQYEWD3PTMY33D2JEUSL3SOYL3ROSEKXLMSV2K567A3I2RBDHDHM) |
| Desk | [`CDEQZT3GB34U5DN4Y774ZTJ6YDS24DSKJVUIUXCGNBBEN7M2TJACZDND`](https://stellar.expert/explorer/testnet/contract/CDEQZT3GB34U5DN4Y774ZTJ6YDS24DSKJVUIUXCGNBBEN7M2TJACZDND) |
| The desk's test USDC | [`CAMS6TS2PEHTVCXKOGEZZASDY6UYM6P6H2QR54VHQPMNYNIGRGEXROOW`](https://stellar.expert/explorer/testnet/contract/CAMS6TS2PEHTVCXKOGEZZASDY6UYM6P6H2QR54VHQPMNYNIGRGEXROOW) |

**Until 2026-12-30:**

| Contract | ID |
|---|---|
| Vault | [`CAHKIPKKND3FAHTXVU7YII23ASGWAK5TXG53B35UO4ZMEJT3N2GZFMIT`](https://stellar.expert/explorer/testnet/contract/CAHKIPKKND3FAHTXVU7YII23ASGWAK5TXG53B35UO4ZMEJT3N2GZFMIT) |
| PTSI | [`CC2PIQ2JL2KIJKLRG2BLWBA66IPSN5OPEDDP4UYWYUDZ6LM6Q53TIHKN`](https://stellar.expert/explorer/testnet/contract/CC2PIQ2JL2KIJKLRG2BLWBA66IPSN5OPEDDP4UYWYUDZ6LM6Q53TIHKN) |
| Price | [`CAMZWJNXU4IBIOBXMM4PNNDSLVVLGZQH72YQPNQGS6SUC64B5MCXF3NX`](https://stellar.expert/explorer/testnet/contract/CAMZWJNXU4IBIOBXMM4PNNDSLVVLGZQH72YQPNQGS6SUC64B5MCXF3NX) |
| Reflector stand-in | [`CBRO3B4VGH255VO5LXZZAX33QLSDGPTTICHKUZSZDQ3MFPLS47FT6LQZ`](https://stellar.expert/explorer/testnet/contract/CBRO3B4VGH255VO5LXZZAX33QLSDGPTTICHKUZSZDQ3MFPLS47FT6LQZ) |
| RedStone stand-in | [`CAAENWKXXUPEN6NYAQFHYTZNWAW2QEFJU66WRSOVH3MZ2FK23QC6CPTM`](https://stellar.expert/explorer/testnet/contract/CAAENWKXXUPEN6NYAQFHYTZNWAW2QEFJU66WRSOVH3MZ2FK23QC6CPTM) |
| Chainlink stand-in | [`CD5HLHDCNWWIEUCLLSNRMMCZTVWH4YUY74TMWWEEWNQEKCNDPMJK6QP7`](https://stellar.expert/explorer/testnet/contract/CD5HLHDCNWWIEUCLLSNRMMCZTVWH4YUY74TMWWEEWNQEKCNDPMJK6QP7) |

The vaults and PTSI tokens are also under `superseded` in `deployments/testnet.json`, and every contract of each set is in the [changelog](../CHANGELOG.md). The bond is the same for all of them.

## The second deployment

**On testnet since 2026-12-31**, with new addresses for the price contract, its sources, PTSI, the vault and the desk. The bond is the same.

| | Contracts of 2026-12-30 | Since 2026-12-31 |
|---|---|---|
| A bond with one price feed | Refused: a price needs two sources | Accepted up to 70%, inside [tighter bounds](parameters.md#a-bond-with-one-price-feed) |
| A clock of `close` on a loan that paid a part or added bonds | Goes on until nothing is owed, or somebody calls `close`, `mint`, `pay` or `withdraw` | Stops when the loan is surely under the line ([S-2](security.md#s-2)) |
| A report nobody acted on | Counts for ever | Counts for two days after the loan could first be closed |

Only the code of the price contract and the vault changed. No default parameter, function, error or stored type did, so the app needed one constant, `LIVE_REPORT_LIFE_SECS` in `lib/potosi/params.ts`. The mark `delays-and-bounds` in `deployments/testnet.json` stays: the app reads it to know how these contracts sell and redeem, and that did not change. The vault fixes its price contract when it is created and PTSI accepts one vault, so it took a new price contract, PTSI, vault and desk. [Verified source](registry.md#verified-source) is not in it.

**The app's own bond keeps its three sources.** The bond with one feed is shown only by `pnpm one-feed:rehearse`, on testnet, with contracts and accounts of the run: [evidence/one-feed-rehearsal.txt](evidence/one-feed-rehearsal.txt).

**The simulation promises less than the vault gives:** it still keeps the clock of a loan that gave a part back, until the report runs out.

## Switching the live site

For the owner: it needs the identities `potosi-issuer`, `potosi-reporter` and `potosi-sources`. Do it in one sitting. **The admin needs two signatures since 2026-12-31, and the scripts of steps 3 and 4 and `pnpm break-it --record` sign with one key**, so they fail: [undo the change first](running.md#undoing-it-and-calls-by-the-admin), which takes two of the three devices, and set it up and record it again afterwards ([the list](running.md#what-stops-working)). The site keeps the old contracts until step 8. Steps 3 to 5 were done on 2026-12-30, and again on 2026-12-31. The list stays for another release. If its source is merged before it is deployed, `DEPLOYED_FROM` (`scripts/lib/wasm-hashes.ts`) has to say from which commit the deployed contracts were built. Everybody's runs before a deployment stop counting, so it is done before anybody is sent the link.

1. **Check the source.** On a clean checkout of the merged branch: `pnpm verify`, `scripts/check-contracts.sh --long`, `pnpm wasm:hashes`.
2. **Tell the holders** of the old vault, and give them time to leave. `pnpm record:accounts` lists who used it.
3. **Deploy the price contract and its sources:** `scripts/deploy-price.sh --fresh --sources`. The sources then belong to `potosi-sources`, whose key the site holds. Moving them later takes five days.
4. **Deploy PTSI and the vault:** `scripts/deploy-vault.sh --fresh`, and the desk for the new price contract with `pnpm desk:deploy --send --fresh`. The first records `"release": "delays-and-bounds"`, which makes the app show the new prices.
5. **Compare the hashes.** `pnpm wasm:hashes` must reproduce the ones now in `deployments/testnet.json`. It finds the hash of the sources in `docs/claims.json`, so the new addresses go there first.
6. **Bring the repository in line:**
   - `lib/potosi/params.ts`: `LIVE_PARAMS` is `DEFAULT_PARAMS`, and `LIVE_REPORT_LIFE_SECS` is the vault's `REPORT_LIFE_SECS`.
   - `scripts/lib/wasm-hashes.ts`: `DEPLOYED_FROM` is empty.
   - `docs/claims.json`: the new addresses and hashes.
   - `docs/security.md` and the notes at the top of `price.md`, `vault.md` and `parameters.md`: deployed.
   - The new addresses in [evidence.md](evidence.md#the-release-of-31-december), [running.md](running.md#what-is-deployed-on-testnet) and [registry.md](registry.md), and the old ones in [the contracts before](#the-contracts-before).
   - `docs/evidence/real-runs.json`: `pnpm judge` checks its loans against the deployed vault, so the ones made before are taken out, and what the README's template and [running.md](running.md#what-is-not-finished) say is recorded is corrected. After step 8 the loan is made again on the site and recorded with `pnpm real-run:record`.
   - Scripts that need functions the new contracts do not have: removed.
   - `CHANGELOG.md`: a block for the deployment ([how](#tags-and-github-releases)).
7. **Fill the records**, in this order:

   ```bash
   node scripts/report-nav.ts --once   # the real official value, and fresh sources
   pnpm markets:setup                  # a new pool and a new lending market for the new PTSI
   pnpm record:wasm                    # the code testnet runs
   pnpm record:judge-loan
   pnpm record:loan
   pnpm record:accounts --deploy 1be2a86f2e0da7e60f820c09eb6d6321e77a30be7701ab9bfddad292a9e6aec3   # the vault's deployment
   pnpm one-feed:rehearse --record     # a bond with one feed, on the deployed code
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
name=testnet-10
commit=e1e407e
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
- An admin that is a single key, if anybody but the owner is to use the vault: [S-18](security.md#s-18). `pnpm admin:signers --check` has to pass. On testnet three different people hold one key each, by the owner's word. Three keys of one person would pass the check too, and would not be three people.
- `mint_price` or `redeem_price` of the new price contract refused after step 7.
- `pnpm judge --live` not passing in full, or one of the five taps failing for a reason other than the network.
- For real bonds: no review by somebody outside the project. This release was reviewed only by its author's own tools.
