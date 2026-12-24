# On-chain evidence

## Test bond

The test bond (`contracts/bond`) deployed and exercised on Stellar testnet. It
is a stand-in for a real tokenized bond and holds no value.

| | |
|---|---|
| Network | Stellar testnet (`Test SDF Network ; September 2015`) |
| Date | 2026-12-24 (UTC) |
| Contract ID | [`CAQ7CXVHO6KDBONQJUDUY7GZ4GKRWU52TUPJRX4RAOHZF7IV4PO6VIAY`](https://stellar.expert/explorer/testnet/contract/CAQ7CXVHO6KDBONQJUDUY7GZ4GKRWU52TUPJRX4RAOHZF7IV4PO6VIAY) |
| Wasm SHA-256 | `31b965a4f37e27327dcdbfebf6c293f1ee51066f4fba2ca24a2fdb11e77822de` |

The Wasm hash of the built file and the one reported for the deployed contract
(`stellar contract info hash --id`) are the same.

### Accounts

| Identity | Public key |
|---|---|
| `potosi-issuer` | `GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA` |
| `potosi-alice` | `GC6FJ2F6WKP3E4AWU5EEJYIJ5VOSMAEDBOUJFKXPQCLJVQA2NW4VAZOG` |
| `potosi-bob` | `GC2FTB7PUW3LSFGEBTVBDEFTCQ3D55M33HA7L53Z5FUJLRFQHW6I7Q6O` |

### Constructor arguments

Issuer `potosi-issuer`, name `Potosi Test Bond`, symbol `TBOND`,
`auth_required` false, `testnet` true, `faucet_cap` 100000000000 (10,000 TBOND).

### Scenario

Amounts are shown in TBOND; the calls pass them with 7 decimals. A rejected call
fails in simulation, so it is never submitted and has no transaction hash. The
CLI reported both as `error: transaction simulation failed: HostError:
Error(Contract, #N)`.

| Step | Call | Result | Transaction |
|---|---|---|---|
| Upload Wasm | `stellar contract deploy` (upload) | Success | [`2632d93c930531bc3a8089fded0afe66623a1ef3d243c0714c32dd70959b0a06`](https://stellar.expert/explorer/testnet/tx/2632d93c930531bc3a8089fded0afe66623a1ef3d243c0714c32dd70959b0a06) |
| Deploy | `__constructor` | Success, contract created | [`1b63d0968af9380a898a1fb63b86fb481fd40f61ac52f980e0bcccee636a7bb4`](https://stellar.expert/explorer/testnet/tx/1b63d0968af9380a898a1fb63b86fb481fd40f61ac52f980e0bcccee636a7bb4) |
| a | issuer: `mint(alice, 1000 TBOND)` | Success | [`dbbbff6206ec81d670981e72fa68e2687c79671cb86da6091662a74d9350518d`](https://stellar.expert/explorer/testnet/tx/dbbbff6206ec81d670981e72fa68e2687c79671cb86da6091662a74d9350518d) |
| b | alice: `transfer(alice, bob, 100 TBOND)` | Success | [`c44d7d489c8715711d8cca89b865782039d59d9f2d14b9c84f4961eddb6788ee`](https://stellar.expert/explorer/testnet/tx/c44d7d489c8715711d8cca89b865782039d59d9f2d14b9c84f4961eddb6788ee) |
| c | issuer: `freeze(alice)` | Success | [`7215c2448be84bcb753a4012d5b6195953b0e88ab6d52ad63bbaee952cae3476`](https://stellar.expert/explorer/testnet/tx/7215c2448be84bcb753a4012d5b6195953b0e88ab6d52ad63bbaee952cae3476) |
| d | alice: `transfer(alice, bob, 1 TBOND)` while frozen | Rejected: `Error(Contract, #200)` (`AccountFrozen`) | none (failed in simulation) |
| e | issuer: `unfreeze(alice)` | Success | [`032c2063d2f952b898bc2435fa2f007139550b4ea1572e505488fc75d88c55e6`](https://stellar.expert/explorer/testnet/tx/032c2063d2f952b898bc2435fa2f007139550b4ea1572e505488fc75d88c55e6) |
| e | alice: `transfer(alice, bob, 1 TBOND)` | Success | [`244faca0e8f2ccfc439202bafcd7a32861db96ecd62ab620116ac4a9754b65fd`](https://stellar.expert/explorer/testnet/tx/244faca0e8f2ccfc439202bafcd7a32861db96ecd62ab620116ac4a9754b65fd) |
| f | issuer: `clawback(bob, 50 TBOND)` | Success | [`e34a87ff2d0b66e384856989e428351957fa29dd30ae163fb6205ebf46996c4d`](https://stellar.expert/explorer/testnet/tx/e34a87ff2d0b66e384856989e428351957fa29dd30ae163fb6205ebf46996c4d) |
| g | bob: `faucet(bob, 10 TBOND)` | Success | [`1948296578ee24783779105b15f2bb0f3e75e8ac88e449a41434d105a120de62`](https://stellar.expert/explorer/testnet/tx/1948296578ee24783779105b15f2bb0f3e75e8ac88e449a41434d105a120de62) |
| g | bob: `faucet(bob, 10001 TBOND)`, over the cap | Rejected: `Error(Contract, #17)` (`FaucetCapReached`) | none (failed in simulation) |
| h | `balance(alice)` | `8990000000` (899 TBOND) | none (read only) |
| h | `balance(bob)` | `610000000` (61 TBOND) | none (read only) |
| h | `is_frozen(alice)` | `false` | none (read only) |

### Reproduce

`scripts/deploy-bond.sh` builds the contract, creates and funds any missing test
identity and deploys a fresh instance. The new instance has its own contract ID.
Testnet is reset from time to time, after which the links above stop resolving.

## Price

The price contract (`contracts/price`) deployed and exercised on Stellar
testnet. **No real oracle is read.** The three oracles are our own test
contracts (`contracts/test-oracle`), and every official value is published by
our own script.

| | |
|---|---|
| Network | Stellar testnet (`Test SDF Network ; September 2015`) |
| Date | 2026-12-24 (UTC) |
| Contract ID | [`CC7XWBQGQ356VGBJXWDWHJH6DV4CF56IHCSIUNLYYW4GR3Z57LCF5XIC`](https://stellar.expert/explorer/testnet/contract/CC7XWBQGQ356VGBJXWDWHJH6DV4CF56IHCSIUNLYYW4GR3Z57LCF5XIC) |
| Wasm SHA-256 | `e1ce1fbe02115c4bd0bb76a06dd3782ada4718e0cb79b727a5ed873b1a35fcdc` |
| Test oracle Wasm SHA-256 | `67b28f01356c39d5a7cd166423f4b06680e5865a6ef8f40738e223ef489e5aae` |

For all four contracts, the hash of the file built at deployment and the one
reported by `stellar contract info hash --id` are the same. Today's
`contracts/price` source builds another file:
[price.md](price.md#the-deployed-wasm-is-not-the-current-source). The transactions below were
looked up on `horizon-testnet.stellar.org`: all are successful except the one
marked as failed.

### Test oracles

| Stands in for | Contract ID | Decimals | Spread |
|---|---|---:|---:|
| Reflector | [`CBK6K2VTLUILSYQD7MOENHFGV6OUQMLHGAJKB6CN7SP76L3UPSTBF6UH`](https://stellar.expert/explorer/testnet/contract/CBK6K2VTLUILSYQD7MOENHFGV6OUQMLHGAJKB6CN7SP76L3UPSTBF6UH) | 7 | -0.02% |
| RedStone | [`CCTYGLM7HRVKUVCXOSQDZU3INBRVW2MNN7K4PQEFTYRA3KTRCK3YMRZJ`](https://stellar.expert/explorer/testnet/contract/CCTYGLM7HRVKUVCXOSQDZU3INBRVW2MNN7K4PQEFTYRA3KTRCK3YMRZJ) | 8 | 0 |
| Chainlink | [`CCQUI4CWFEGXT635PKUBVU7HST5S6LI63JYUIC27WR75UTNCQT7EZOJT`](https://stellar.expert/explorer/testnet/contract/CCQUI4CWFEGXT635PKUBVU7HST5S6LI63JYUIC27WR75UTNCQT7EZOJT) | 14 | +0.03% |

### Accounts

| Identity | Role | Public key |
|---|---|---|
| `potosi-issuer` | admin of the price contract and the test oracles | `GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA` |
| `potosi-reporter` | reporter | `GA6ZN5UFMQZLETN7DF5PUBMVGGRYC2CQ5LITP4RQCCOXU7DE4CZ6UBTK` |
| `potosi-alice` | used as the non-reporter | `GC6FJ2F6WKP3E4AWU5EEJYIJ5VOSMAEDBOUJFKXPQCLJVQA2NW4VAZOG` |

### Constructor arguments

Admin `potosi-issuer`, reporter `potosi-reporter`, the default parameters of
`lib/potosi/params.ts`, the three test oracles, asset `Other("TBOND")`, first
official value 10850000 (1.0850000) at ledger time 1798083144.

### Deployment

| Step | Call | Result | Transaction |
|---|---|---|---|
| Upload test oracle Wasm | upload | Success | [`b1dd494f5f4cf7d92b9c487cc2d0ad67752d1acc614a2d657de34010b769c160`](https://stellar.expert/explorer/testnet/tx/b1dd494f5f4cf7d92b9c487cc2d0ad67752d1acc614a2d657de34010b769c160) |
| Deploy Reflector stand-in | `__constructor` | Success | [`3eebcc2c7552587351df72144cefaa7dda91e7fe7108d32b2ef1e30c33bdb9a7`](https://stellar.expert/explorer/testnet/tx/3eebcc2c7552587351df72144cefaa7dda91e7fe7108d32b2ef1e30c33bdb9a7) |
| Set it | `set_price(10847830, 1798083119)` | Success | [`348f40d3a630fcaadafb83fc3e5d0c9729859a4bbc209817d768779fa58f1898`](https://stellar.expert/explorer/testnet/tx/348f40d3a630fcaadafb83fc3e5d0c9729859a4bbc209817d768779fa58f1898) |
| Deploy RedStone stand-in | `__constructor` | Success | [`49035371b04d2ba75b32832d9f01a6f79d690c0faab1ce8ec8b9fec86aa5522e`](https://stellar.expert/explorer/testnet/tx/49035371b04d2ba75b32832d9f01a6f79d690c0faab1ce8ec8b9fec86aa5522e) |
| Set it | `set_price(108500000, 1798083129)` | Success | [`078a2c6c122c8aaa7e141da77d42600a870e025741fde4d34ced0271dc803a9e`](https://stellar.expert/explorer/testnet/tx/078a2c6c122c8aaa7e141da77d42600a870e025741fde4d34ced0271dc803a9e) |
| Deploy Chainlink stand-in | `__constructor` | Success | [`0b2d1ed61e340b3bea4e9ed645aaaf9d432b8ce1edac17eb1ebef374ff340ca3`](https://stellar.expert/explorer/testnet/tx/0b2d1ed61e340b3bea4e9ed645aaaf9d432b8ce1edac17eb1ebef374ff340ca3) |
| Set it | `set_price(108532550000000, 1798083139)` | Success | [`f46998feffcd7bc5bcea8e879acb250340e64df9a75682ef94185e18604e1d5b`](https://stellar.expert/explorer/testnet/tx/f46998feffcd7bc5bcea8e879acb250340e64df9a75682ef94185e18604e1d5b) |
| Upload price Wasm | upload | Success | [`fd7cca316715578c424eb6883b96b35dda9e2e2eddfd39e8b8f8cfb184ad183a`](https://stellar.expert/explorer/testnet/tx/fd7cca316715578c424eb6883b96b35dda9e2e2eddfd39e8b8f8cfb184ad183a) |
| Deploy price contract | `__constructor` | Success | [`0f6d91f9c1e2fc40222cb9effa02fe6ec877f663d61bf62021c44fbfa30bd2c9`](https://stellar.expert/explorer/testnet/tx/0f6d91f9c1e2fc40222cb9effa02fe6ec877f663d61bf62021c44fbfa30bd2c9) |

The price Wasm was uploaded shortly before the run of the deploy script, while
checking the constructor's argument formats; the script then found it already
installed.

### Scenario

Prices are dollars per bond with 7 decimals.

| Step | Call | Result | Transaction |
|---|---|---|---|
| a | views after deployment | `nav_accrued` 10850000, `oracle_median` 10850000, `mint_price` 10850000, `staleness_secs` 10, `max_ltv_bps` 9000 | none (read only) |
| b | `report-nav.ts --once`, reporter: `report_nav(10850002, 1798083284)` | Success | [`170f17e35b64d13447217a36b9dd037155a7cfcd6ff271661717fe639f6cbbc7`](https://stellar.expert/explorer/testnet/tx/170f17e35b64d13447217a36b9dd037155a7cfcd6ff271661717fe639f6cbbc7) |
| b | admin: Reflector stand-in `set_price(10847831, …)` | Success | [`f56a9588553b97bf11f4c770366751b417c809bd1f7cdea8a9adf1f5ea18738c`](https://stellar.expert/explorer/testnet/tx/f56a9588553b97bf11f4c770366751b417c809bd1f7cdea8a9adf1f5ea18738c) |
| b | admin: RedStone stand-in `set_price(108500020, …)` | Success | [`5d9d56addd53838b81d7f208d5f9c806195b852e54c5bfaf297a87fda5429f5a`](https://stellar.expert/explorer/testnet/tx/5d9d56addd53838b81d7f208d5f9c806195b852e54c5bfaf297a87fda5429f5a) |
| b | admin: Chainlink stand-in `set_price(108532570006000, …)` | Success | [`6516a792f8db98c567bccb84fc310cf56bb3a963657e6f0b2e4806ec62870b0b`](https://stellar.expert/explorer/testnet/tx/6516a792f8db98c567bccb84fc310cf56bb3a963657e6f0b2e4806ec62870b0b) |
| c | views after the report | `nav_accrued` 10850002, `oracle_median` 10850002, `mint_price` 10850002, `staleness_secs` 25, `max_ltv_bps` 9000 | none (read only) |
| d | reporter: `report_nav(10850002, 1798086924)`, an hour in the future | Rejected: `Error(Contract, #18)` (`InvalidReport`) | none (failed in simulation) |
| e | reporter: `report_nav(11392502, 1798083324)`, a 5% jump | Rejected: `Error(Contract, #18)` (`InvalidReport`) | none (failed in simulation) |
| f | `potosi-alice`: `report_nav(10850003, 1798083334)` without the reporter's signature | Failed on chain: `InvokeHostFunction(Trapped)` | [`8c311ae43ad4347d408c3e9faa7b60558f6dff8a8103c48ae496014367fef9fd`](https://stellar.expert/explorer/testnet/tx/8c311ae43ad4347d408c3e9faa7b60558f6dff8a8103c48ae496014367fef9fd) |
| g | `report-nav.ts --weekend`: Reflector stand-in `set_price(10847831, 1798083349)` | Success | [`b4ba82de347b2bd599fd525e49c89eda6f3adf6cef320205b59e7fbf6c99e905`](https://stellar.expert/explorer/testnet/tx/b4ba82de347b2bd599fd525e49c89eda6f3adf6cef320205b59e7fbf6c99e905) |
| g | RedStone stand-in `set_price(108500020, 1798083349)` | Success | [`2ffbcd18a4173b0b0eed5c412b51a864a0a03cb0489693490899bb58a4c377d8`](https://stellar.expert/explorer/testnet/tx/2ffbcd18a4173b0b0eed5c412b51a864a0a03cb0489693490899bb58a4c377d8) |
| g | Chainlink stand-in `set_price(108532570006000, 1798083349)` | Success | [`86bde871bbc3ba545eb905209e1a92c80141282eaea6732f3ae3cf2b8a577663`](https://stellar.expert/explorer/testnet/tx/86bde871bbc3ba545eb905209e1a92c80141282eaea6732f3ae3cf2b8a577663) |
| h | views at the end | `last_report` (10850002, 1798083284), `nav_accrued` 10850003, `oracle_median` 10850002, `mint_price` 10850002, `staleness_secs` 80, `max_ltv_bps` 9000 | none (read only) |

For step f the transaction was built, simulated, signed by `potosi-alice` alone
and sent, leaving the reporter's authorization unsigned. (A plain
`stellar contract invoke` stops earlier, in the CLI, with `Missing signing key
for account GA6Z…`.)

### Accrual rate lowered

On 2026-12-24 `scripts/set-price-params.sh --send`, signed by `potosi-issuer`,
changed `accrual_rate_per_day` from 1000 to 800 with `set_params`. The other
parameters were sent back unchanged, and `params()` then returned exactly what
was sent. Why: [accrual.md](accrual.md). Transaction:
[`5edb322adf03cb5c8980e1b8c466723313e2cade51ed158518cdf1bf08be0e98`](https://stellar.expert/explorer/testnet/tx/5edb322adf03cb5c8980e1b8c466723313e2cade51ed158518cdf1bf08be0e98).

### Oracle readings

Each cell is `price` / `timestamp` as returned by `lastprice`.

| When | Reflector stand-in | RedStone stand-in | Chainlink stand-in |
|---|---|---|---|
| step a | 10847830 / 1798083119 | 108500000 / 1798083129 | 108532550000000 / 1798083139 |
| step c | 10847831 / 1798083284 | 108500020 / 1798083284 | 108532570006000 / 1798083284 |
| step h | 10847831 / 1798083349 | 108500020 / 1798083349 | 108532570006000 / 1798083349 |

### Reproduce

`scripts/deploy-price.sh` builds both contracts, creates and funds any missing
test identity, deploys fresh instances and overwrites
`deployments/testnet.json`. `node scripts/report-nav.ts` then publishes a
value. The readings stay usable for 2 hours, so without a new run of the script
`oracle_median` and `mint_price` fail with `Error(Contract, #7)`.

## PTSI and vault

PTSI (`contracts/ptsi`) and the vault (`contracts/vault`) with freeze handling,
the agent permission, the 30-day storage lifetime and a close line at 92% of the
bonds' value, wired to the test bond and price contract above, which were not
redeployed. PTSI holds no value.

| | |
|---|---|
| Date | 2026-12-24 (UTC) |
| PTSI contract ID | [`CDBAWJLVW4XGDXLWWXHE7QKU643G5NDIY3BO7YHGQONZMRZ3O5HB5T6F`](https://stellar.expert/explorer/testnet/contract/CDBAWJLVW4XGDXLWWXHE7QKU643G5NDIY3BO7YHGQONZMRZ3O5HB5T6F) |
| PTSI Wasm SHA-256 | `0233fab84dd40c9033bc36044839109a1b8972ae8e64c3336e78f3d7b9b77c72` (14,117 bytes) |
| Vault contract ID | [`CB7VIP7GW3ED7JQCDGLTLOSKMZKLDQYR6HS73IMFSCQJOY4XZXI3EZU7`](https://stellar.expert/explorer/testnet/contract/CB7VIP7GW3ED7JQCDGLTLOSKMZKLDQYR6HS73IMFSCQJOY4XZXI3EZU7) |
| Vault Wasm SHA-256 | `1d0abe17e6f5b846e75339321ca54b1e7ffc7e72a58d030ea1f0e233f9a475af` (42,068 bytes) |
| Admin of both | `potosi-issuer`, `GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA` |

For both contracts, the hash of the built file and the one reported by
`stellar contract info hash` are the same.

**Superseded.** No longer used, and also listed under `superseded` in
`deployments/testnet.json`:

- PTSI `CANZ7X3Z6V6I4EU4YXU4RQBJRHZFHQEB25PZKSSNUXAMSPVLAUKYYAWQ` and vault
  `CCEFDIJ73CCL2PY7EXKIL2TAGDBKESUFPN7FM3E62CEZR2HICI2LG43X`: no `close_ltv_bps`,
  so closing was measured against the borrowing limit, which falls as the price
  ages.
- PTSI `CBWTG7L6Z4FBUMIGAI4GFQVVBJP6ZFACN2O72HFPQLSURZNCAIA6ZGPH` and vault
  `CDPZA22OSJPFXAS4WTPGEGYVNLR5OOSMEDRCWBSCM7IDMA3A52EGX26D`: no `sync_freeze`
  and no agent functions.

### Constructor arguments

PTSI: admin `potosi-issuer`. Vault: admin `potosi-issuer`, the test bond, PTSI,
the price contract, and `account_cap` 1000000000000 (100,000 PTSI),
`total_cap` 100000000000000 (10,000,000 PTSI), `sell_fee_bps` 20,
`redeem_fee_bps` 10, `redeem_from_min_ltv_bps` 8000, `close_ltv_bps` 9200,
`close_bonus_bps` 200, `close_delay_secs` 86400.

### Deployment

| Step | Call | Fee (stroops) | Transaction |
|---|---|---:|---|
| Deploy PTSI | `__constructor` | 34629 | [`33a11e6a2574d0d70bab1fc459f49105aac362d67d7ec4d73035a52e5edfd849`](https://stellar.expert/explorer/testnet/tx/33a11e6a2574d0d70bab1fc459f49105aac362d67d7ec4d73035a52e5edfd849) |
| Upload vault Wasm | upload | 25930504 | [`66fd5e93c5c65ba48dfd8481bfa79618b0254af05f4ec3e073f12b6aa03a82da`](https://stellar.expert/explorer/testnet/tx/66fd5e93c5c65ba48dfd8481bfa79618b0254af05f4ec3e073f12b6aa03a82da) |
| Deploy the vault | `__constructor` | 113747 | [`97541a01a3415344c82dddfcf5b1f6bc65fc57586eb09ff503f1e81018edfe20`](https://stellar.expert/explorer/testnet/tx/97541a01a3415344c82dddfcf5b1f6bc65fc57586eb09ff503f1e81018edfe20) |
| Name the vault in PTSI | `set_vault` | 130501 | [`7ecff425ddc672554e762294ead17a0465813288db2519d0325ac9f46d9017c5`](https://stellar.expert/explorer/testnet/tx/7ecff425ddc672554e762294ead17a0465813288db2519d0325ac9f46d9017c5) |

The PTSI Wasm did not change, so it was not uploaded again. It was uploaded by
[`2b5688770470ef6ff64c91782deb8ccc87bc268bfd32bf4c79ccf2a22237af2a`](https://stellar.expert/explorer/testnet/tx/2b5688770470ef6ff64c91782deb8ccc87bc268bfd32bf4c79ccf2a22237af2a).

### First deposit

The first `deposit` after this deployment cost **85271191 stroops (8.53 XLM)**.
It was the market maker's, while moving the [swap market](markets.md) to this
PTSI. With the first contracts, which extended storage to the network's maximum,
it cost 458066967 (45.8 XLM).

| Call | Fee (stroops) | Transaction |
|---|---:|---|
| `deposit(564)`, the first | 85271191 | [`5a15aecfa9f37715e0c2e9faf6b711f409822717b7074615402ad8cb332b3879`](https://stellar.expert/explorer/testnet/tx/5a15aecfa9f37715e0c2e9faf6b711f409822717b7074615402ad8cb332b3879) |
| `mint(500)` | 87915 | [`56af3334a4d52e3ccb4a257d5185a8b1a95111cdd1874668850b8431b75690b1`](https://stellar.expert/explorer/testnet/tx/56af3334a4d52e3ccb4a257d5185a8b1a95111cdd1874668850b8431b75690b1) |

Later deposits cost 159645.

### Scripted path

Two complete runs of `pnpm path:testnet`, each with new accounts. Amounts are in
bonds and PTSI; the calls pass them with 7 decimals. The mint price of run 1 was
1.0850593 and the limit 9000 bps.

#### User path

Run 1 used `potosi-path-678fe4` (`GAFVUPKYQTZ5N4LARKI7KLEYP6242EVTQXT42RVB5BPCGQ64BZHP3IYE`).

| # | Step | Fee (stroops) | Run 1 | Run 2 |
|---|---|---:|---|---|
| 1 | faucet 1,100 TBOND | 87804 | [`bbd54fc43182891673292f5f0a2c641db9b23ca7b94ed8bdab65fcaae831fd9b`](https://stellar.expert/explorer/testnet/tx/bbd54fc43182891673292f5f0a2c641db9b23ca7b94ed8bdab65fcaae831fd9b) | [`761c52363b768b4d9ab9b20e5a97579d81151d61bc734dda6c7cf8ab5e231db4`](https://stellar.expert/explorer/testnet/tx/761c52363b768b4d9ab9b20e5a97579d81151d61bc734dda6c7cf8ab5e231db4) |
| 2 | deposit 1,000 bonds | 159645 | [`a6d02487fc578bbef709cdc30ec603f6c6967c24df603c5cada4813210bb748e`](https://stellar.expert/explorer/testnet/tx/a6d02487fc578bbef709cdc30ec603f6c6967c24df603c5cada4813210bb748e) | [`29ee50f87fba4e4ed11335da4fdbf93d6a5da33f056f575393e9652bf2c2d8d6`](https://stellar.expert/explorer/testnet/tx/29ee50f87fba4e4ed11335da4fdbf93d6a5da33f056f575393e9652bf2c2d8d6) |
| 3 | mint 500 PTSI | 64653 / 28880 | [`e7e558ee9576a319fbe62cac410f0552dfaedf2f767a2160704803d3b09840ed`](https://stellar.expert/explorer/testnet/tx/e7e558ee9576a319fbe62cac410f0552dfaedf2f767a2160704803d3b09840ed) | [`c6d26838626d52b9d61ffbb3438c773ec0af97c92d9df644d0cf05b4e50a27af`](https://stellar.expert/explorer/testnet/tx/c6d26838626d52b9d61ffbb3438c773ec0af97c92d9df644d0cf05b4e50a27af) |
| 4 | pay 100 PTSI to potosi-bob | 29170 / 62080 | [`7df7fa76473b75905e34bc87d752da80827ac303e55aba052e4bcf3243ccc80b`](https://stellar.expert/explorer/testnet/tx/7df7fa76473b75905e34bc87d752da80827ac303e55aba052e4bcf3243ccc80b) | [`ee5d3196c02d18b2d6e6fabbce9bc0efee03af4feb78d2c602e9c3fd499c3103`](https://stellar.expert/explorer/testnet/tx/ee5d3196c02d18b2d6e6fabbce9bc0efee03af4feb78d2c602e9c3fd499c3103) |
| 5 | sell 50 bonds | 64373 | [`09778dda6cc31ac93e375321d58922af170e8d3463cc40d70ca3c830f79de3a5`](https://stellar.expert/explorer/testnet/tx/09778dda6cc31ac93e375321d58922af170e8d3463cc40d70ca3c830f79de3a5) | [`4ec0470f097db6e441da84626325d60a9d8aae02d9b0c11a7324a968e68c9227`](https://stellar.expert/explorer/testnet/tx/4ec0470f097db6e441da84626325d60a9d8aae02d9b0c11a7324a968e68c9227) |
| 6 | redeem 20 PTSI | 13713 | [`21e9d2e50609235cf2bd0bee9ae3700c35170f88ebda02252a8ff6f1cdd7cd6b`](https://stellar.expert/explorer/testnet/tx/21e9d2e50609235cf2bd0bee9ae3700c35170f88ebda02252a8ff6f1cdd7cd6b) | [`7570b93fe0cb838a7ff337f465b2ab9454862b3c285af2899eb89e6d37b2c91d`](https://stellar.expert/explorer/testnet/tx/7570b93fe0cb838a7ff337f465b2ab9454862b3c285af2899eb89e6d37b2c91d) |
| 7 | repay its whole balance | 9871 | [`fdb2133ec7e9d222de180c4ec473782f038a8562146f988702aed5f685a577a4`](https://stellar.expert/explorer/testnet/tx/fdb2133ec7e9d222de180c4ec473782f038a8562146f988702aed5f685a577a4) | [`f3bcc5bd2caba1d9f3e2186871223aa4aa21f48fa2b20ee7876f54339eec555a`](https://stellar.expert/explorer/testnet/tx/f3bcc5bd2caba1d9f3e2186871223aa4aa21f48fa2b20ee7876f54339eec555a) |
| 8 | withdraw 931 bonds | 12866 | [`27297244d6521d232cbf396d76b114fa5e5b9a5bf256e1dd37f78eee394a8508`](https://stellar.expert/explorer/testnet/tx/27297244d6521d232cbf396d76b114fa5e5b9a5bf256e1dd37f78eee394a8508) | [`5a8e7a5d8e52e1d54e595bf62fd5a0e645cbcb7d531703833fe2b00ad171816b`](https://stellar.expert/explorer/testnet/tx/5a8e7a5d8e52e1d54e595bf62fd5a0e645cbcb7d531703833fe2b00ad171816b) |
| 9 | **Failed on chain**: deposit for potosi-alice signed by potosi-bob | 13267 | [`fced3596eae63492e5213d84412be5c05fc8a69a0cd3d59f578ff4e6628643f7`](https://stellar.expert/explorer/testnet/tx/fced3596eae63492e5213d84412be5c05fc8a69a0cd3d59f578ff4e6628643f7) | [`a9f0823cefc767137e3653b4c316b7d5ff54b135dde6472f0c78fb3ba9f3f992`](https://stellar.expert/explorer/testnet/tx/a9f0823cefc767137e3653b4c316b7d5ff54b135dde6472f0c78fb3ba9f3f992) |

The last step is a `deposit` for `potosi-alice` signed by `potosi-bob` alone.
Figures differ a little between runs; these are run 1: 54.1445538 PTSI for 50
bonds sold, 18.4137078 bonds for 20 PTSI redeemed, and a `withdraw` of 931 bonds
that left 69 against a debt of 65.8554462.

Rejected in simulation, so never submitted:

| Call | Error |
|---|---|
| `mint` one unit above the limit | 4 `AboveLimit` |
| `repay` one unit more than the debt | 11 `RepayExceedsDebt` |
| `withdraw` one unit more than the collateral | 10 `InsufficientCollateral` |
| `deposit` of zero | 2 `InvalidAmount` |
| `redeem_from` 1 PTSI while the reserve covers it | 307 `ReserveSufficient` |

After it, in run 1: `totals` {"collateral":"6330000000","debt":"5658554462","reserve":"315862922","sold":"341445538","surplus":"0"}, `health` {"bonds_expected":"6645862922","bonds_held":"6645862922","frozen":false,"shortfall":"0"}.

#### Close line

The script reads `config()` and stops unless `close_ltv_bps` is 9200. A new
account, in run 1 `potosi-close-user-bc1061` (`GDNTIXC5YWVDH6CJ425TXAYJCZ5MX3PQQOCMNZ6HNN7UVY46STUG45BP`), then borrows the most the limit allows,
97.6553370 PTSI against 100 bonds, and `potosi-bob` calls `close` on it.

| # | Step | Fee (stroops) | Run 1 | Run 2 |
|---|---|---:|---|---|
| 10 | user: faucet 200 TBOND | 87804 | [`1fc56e0fb0dfdc723324a753d2a7786f064096050a0ac9650fd559e4dd6a0ef4`](https://stellar.expert/explorer/testnet/tx/1fc56e0fb0dfdc723324a753d2a7786f064096050a0ac9650fd559e4dd6a0ef4) | [`b9ac6b564bd474b716c312690db6ed81438a00e64f1c23da6b19ba1465f9e2f8`](https://stellar.expert/explorer/testnet/tx/b9ac6b564bd474b716c312690db6ed81438a00e64f1c23da6b19ba1465f9e2f8) |
| 11 | user: deposit 100 bonds | 159645 | [`1ddf95f143aa0f63fe5c1a5856926c02c04e6dd787195b221fcb54ef4bfcdfc2`](https://stellar.expert/explorer/testnet/tx/1ddf95f143aa0f63fe5c1a5856926c02c04e6dd787195b221fcb54ef4bfcdfc2) | [`4367dcec51a17398b5405a871b61ed0a46e4b8a21bf4a02283d888f3db7d57a7`](https://stellar.expert/explorer/testnet/tx/4367dcec51a17398b5405a871b61ed0a46e4b8a21bf4a02283d888f3db7d57a7) |
| 12 | user: mint the most the limit allows | 28879 | [`2e2cd6d5c01a321a12871983dfb57433d74bc11433360b4c569cbaca9dc256e9`](https://stellar.expert/explorer/testnet/tx/2e2cd6d5c01a321a12871983dfb57433d74bc11433360b4c569cbaca9dc256e9) | [`5639273391368dbbbe8d40f70674e970aac9baad2809b918a97e1cc0aab180a8`](https://stellar.expert/explorer/testnet/tx/5639273391368dbbbe8d40f70674e970aac9baad2809b918a97e1cc0aab180a8) |
| 13 | potosi-bob: `close` the healthy position | 6047 | [`e614aedf8ea43947fd7c094df6e866b2170383a0710f0b5bc790d2e7de5d5d34`](https://stellar.expert/explorer/testnet/tx/e614aedf8ea43947fd7c094df6e866b2170383a0710f0b5bc790d2e7de5d5d34) | [`24bf98a0fbf7e78bf26e51fbeba9d651df7286c51492a320f59ad6da8a88674a`](https://stellar.expert/explorer/testnet/tx/24bf98a0fbf7e78bf26e51fbeba9d651df7286c51492a320f59ad6da8a88674a) |
| 14 | user: repay everything | 58707 | [`5c1d48c172d278bf13b87d3c07f5575e355cd16bff045514360470e1b3e1d2aa`](https://stellar.expert/explorer/testnet/tx/5c1d48c172d278bf13b87d3c07f5575e355cd16bff045514360470e1b3e1d2aa) | [`fe817a66bd809ea2751309340bcf74820329bbc0c928dda460530a5f2f05c698`](https://stellar.expert/explorer/testnet/tx/fe817a66bd809ea2751309340bcf74820329bbc0c928dda460530a5f2f05c698) |
| 15 | user: withdraw everything | 11140 | [`eec26c6339446ee5fe6d45defee0f73d68e4161a1242d805768f60af2786bfae`](https://stellar.expert/explorer/testnet/tx/eec26c6339446ee5fe6d45defee0f73d68e4161a1242d805768f60af2786bfae) | [`efdab4b042d8d829957f3c214ef76808184596972325ef7b3129418933700a8c`](https://stellar.expert/explorer/testnet/tx/efdab4b042d8d829957f3c214ef76808184596972325ef7b3129418933700a8c) |

After the `close`, `over_limit_since` was empty, the debt and the collateral were
unchanged: the position was at the borrowing limit, under the close line, so no
clock started. A position over the line was not produced on testnet; the clock
and the payment are covered by the contract tests.

#### Agent and freeze

Run 1 used `potosi-agent-user-195995` (`GDRYDB4FLZIX47Z63ML7TX2UWEWR7NO4O2URAXIKOXBV7HDSGUX2VRF7`) with the agent `potosi-agent-c4d55f` (`GARBBQGHMB53XPTM3MTDTHK4HNLRVTEESOQSFDXNNEJ3UAPIK64VFAZ6`); then
`potosi-frozen-31f810` (`GDOPXHSM5VE2GLLGXG72LNMTGRDXUQGKGM5LVVAMTM53NYRC2SNZYIIM`), `potosi-healthy-8c401b` (`GBUMOZX5QVPLYMBENQVLSJETOC6SY2A7AGD6KFMXAJ2NENCNGIBY2VF3`) and `potosi-stranger-ca9f3c` (`GABIOYUXPGNERACL4I4FEUJGO7M7SLO6CTB2ZZ36OGGMBFOMMXKCIQMK`).

| # | Step | Fee (stroops) | Run 1 | Run 2 |
|---|---|---:|---|---|
| 16 | user: faucet 300 TBOND | 87804 | [`b39576c30aa813ed9481ee52c6ae1e63d2d2421506bafce711f5fa0d48263705`](https://stellar.expert/explorer/testnet/tx/b39576c30aa813ed9481ee52c6ae1e63d2d2421506bafce711f5fa0d48263705) | [`b5f577f817cbbc2c6e0d776b6c4d9b931d44fb13c3a4b0e86ee72cd56dd5143c`](https://stellar.expert/explorer/testnet/tx/b5f577f817cbbc2c6e0d776b6c4d9b931d44fb13c3a4b0e86ee72cd56dd5143c) |
| 17 | user: deposit 200 bonds | 159645 | [`6eb724f004135322cb26db0c121c31ea0ee4baf6c878be4a8cd14ecf95387e23`](https://stellar.expert/explorer/testnet/tx/6eb724f004135322cb26db0c121c31ea0ee4baf6c878be4a8cd14ecf95387e23) | [`b7d88a344da2fb6e2040432914cefb0499fbb5ed4b80bc278174c526034cb1b4`](https://stellar.expert/explorer/testnet/tx/b7d88a344da2fb6e2040432914cefb0499fbb5ed4b80bc278174c526034cb1b4) |
| 18 | user: mint 150 PTSI | 28879 | [`27bb3b6faf1827dbebdca359347477dd1246a865e56366e698464ccb97163832`](https://stellar.expert/explorer/testnet/tx/27bb3b6faf1827dbebdca359347477dd1246a865e56366e698464ccb97163832) | [`b5ed1d2b81144cd985e1a16be91e4f2055d18bff4d184878484925397ee4b5ef`](https://stellar.expert/explorer/testnet/tx/b5ed1d2b81144cd985e1a16be91e4f2055d18bff4d184878484925397ee4b5ef) |
| 19 | user: set_agent, 100 per operation, 150 per day, one hour | 219772 | [`fb19ba6a89887395a9cf5039faa7606f3cd41af54847295477436ad5ce93ec87`](https://stellar.expert/explorer/testnet/tx/fb19ba6a89887395a9cf5039faa7606f3cd41af54847295477436ad5ce93ec87) | [`8b4b0e9c69a6fc395cca56661d5dd58808e9072f33b16b8a0fa5cc4fd0d49295`](https://stellar.expert/explorer/testnet/tx/8b4b0e9c69a6fc395cca56661d5dd58808e9072f33b16b8a0fa5cc4fd0d49295) |
| 20 | user: allow the vault 200 TBOND at the bond | 8004 | [`6dc93f1c16ebd11a66758d6021f9ed97ff18440b22cbc8fd1e478259d1396d6f`](https://stellar.expert/explorer/testnet/tx/6dc93f1c16ebd11a66758d6021f9ed97ff18440b22cbc8fd1e478259d1396d6f) | [`8fe75a70fba5ff3a1f820cb324a1098f384f5d0294b8ef4ed9ac77a711891489`](https://stellar.expert/explorer/testnet/tx/8fe75a70fba5ff3a1f820cb324a1098f384f5d0294b8ef4ed9ac77a711891489) |
| 21 | agent: agent_topup 100 bonds | 14863 | [`63bce2e1551b193fc26d1775645ce6faa6529460bced59e4b05d254d2a361d41`](https://stellar.expert/explorer/testnet/tx/63bce2e1551b193fc26d1775645ce6faa6529460bced59e4b05d254d2a361d41) | [`08e6dfb5063b07c25be08779baba682e52a8a20874270a02c58eab7ad76c9227`](https://stellar.expert/explorer/testnet/tx/08e6dfb5063b07c25be08779baba682e52a8a20874270a02c58eab7ad76c9227) |
| 22 | agent: agent_repay 100 PTSI | 60550 | [`7e4084c28d3029e4c562d28a057cf5aafde31965500645feb9ea6479011a3e23`](https://stellar.expert/explorer/testnet/tx/7e4084c28d3029e4c562d28a057cf5aafde31965500645feb9ea6479011a3e23) | [`a7cefe2f028df1c03b85480e50822652b1849c11222e93ae9e9a954015fabe12`](https://stellar.expert/explorer/testnet/tx/a7cefe2f028df1c03b85480e50822652b1849c11222e93ae9e9a954015fabe12) |
| 23 | **Failed on chain**: the agent calls mint for the user | 14981 | [`624bf5d47af93c73ba144a7848fbe7d6763281c9bf2a859a29859ee6144725d8`](https://stellar.expert/explorer/testnet/tx/624bf5d47af93c73ba144a7848fbe7d6763281c9bf2a859a29859ee6144725d8) | [`e3e1e628b962453e8d7d83c598bcceeccab4162bfcda3878f6a0290a2f4e4899`](https://stellar.expert/explorer/testnet/tx/e3e1e628b962453e8d7d83c598bcceeccab4162bfcda3878f6a0290a2f4e4899) |
| 24 | **Failed on chain**: the agent calls withdraw for the user | 14640 | [`3fee30a37317dd2761465b0b4d03952c8304d93997d7744b4ba19d20f94175bf`](https://stellar.expert/explorer/testnet/tx/3fee30a37317dd2761465b0b4d03952c8304d93997d7744b4ba19d20f94175bf) | [`ffb55a8360105754b2176923ac99b573cfa6dfaf1beda19c664f25d41614348a`](https://stellar.expert/explorer/testnet/tx/ffb55a8360105754b2176923ac99b573cfa6dfaf1beda19c664f25d41614348a) |
| 25 | user: revoke_agent | 3933 | [`0db12a7f604fa735712eb6a1ce96570a16a6878e64037aaa300ab02d3b1bf86b`](https://stellar.expert/explorer/testnet/tx/0db12a7f604fa735712eb6a1ce96570a16a6878e64037aaa300ab02d3b1bf86b) | [`0929a323979ef4eff982b5b4bf23cc60cc19117757836532ab523054b34aab58`](https://stellar.expert/explorer/testnet/tx/0929a323979ef4eff982b5b4bf23cc60cc19117757836532ab523054b34aab58) |
| 26 | frozen: faucet 500 TBOND | 87804 | [`a5ef83ffe8b466565a474cf2e39f21f53ee5932d465324b3a70a853370ce2584`](https://stellar.expert/explorer/testnet/tx/a5ef83ffe8b466565a474cf2e39f21f53ee5932d465324b3a70a853370ce2584) | [`152687283ca1f1040194e87c4bfa6387a4de1ffbf40ba9fb16214bf6268abd69`](https://stellar.expert/explorer/testnet/tx/152687283ca1f1040194e87c4bfa6387a4de1ffbf40ba9fb16214bf6268abd69) |
| 27 | frozen: deposit 400 bonds | 159645 | [`2ab39a2c7fdd840f65ce836d8de7b431f8525467147be722a2ee42b83fb5b1f9`](https://stellar.expert/explorer/testnet/tx/2ab39a2c7fdd840f65ce836d8de7b431f8525467147be722a2ee42b83fb5b1f9) | [`f04c0c634ab2edb95b220f5acef8214623127039b3b5047323fc597a04cf4ab2`](https://stellar.expert/explorer/testnet/tx/f04c0c634ab2edb95b220f5acef8214623127039b3b5047323fc597a04cf4ab2) |
| 28 | frozen: mint 100 PTSI | 28880 | [`36f5cc03e5285ab9a6eda6a572b170c7cca3b92000855e07d77442dc7c1ea99e`](https://stellar.expert/explorer/testnet/tx/36f5cc03e5285ab9a6eda6a572b170c7cca3b92000855e07d77442dc7c1ea99e) | [`47fa5dea8ab4377bcd956366fd17d476eabae9648fc9aaa4cf12bfc9e6a255b8`](https://stellar.expert/explorer/testnet/tx/47fa5dea8ab4377bcd956366fd17d476eabae9648fc9aaa4cf12bfc9e6a255b8) |
| 29 | healthy: faucet 300 TBOND | 87804 | [`3f32eb40a4318b62a0b115a8ae9f79b65994bc992a7dacb748be697969de9e24`](https://stellar.expert/explorer/testnet/tx/3f32eb40a4318b62a0b115a8ae9f79b65994bc992a7dacb748be697969de9e24) | [`7f22eccaa639e4c4c040dc82929fd0855e23298a67adb9dee2292489c1cde55e`](https://stellar.expert/explorer/testnet/tx/7f22eccaa639e4c4c040dc82929fd0855e23298a67adb9dee2292489c1cde55e) |
| 30 | healthy: deposit 200 bonds | 159645 | [`3ac5dd47776da52c3b86dba957e694e6cc8c855171a2609f11ab8d61665347b6`](https://stellar.expert/explorer/testnet/tx/3ac5dd47776da52c3b86dba957e694e6cc8c855171a2609f11ab8d61665347b6) | [`1856d720e2e48e6544a9b9eaf51a8cef121dd77db9b8509439d82ba27ec8f279`](https://stellar.expert/explorer/testnet/tx/1856d720e2e48e6544a9b9eaf51a8cef121dd77db9b8509439d82ba27ec8f279) |
| 31 | healthy: mint 50 PTSI | 28879 | [`b019634d12664105e7d051f2c49c9aaf3bf9b9869e9a0c47ac5c0df8905a4a2c`](https://stellar.expert/explorer/testnet/tx/b019634d12664105e7d051f2c49c9aaf3bf9b9869e9a0c47ac5c0df8905a4a2c) | [`e69078a6cdf4eeffd72a9486ce1fb0904010f1474fdc4570fe8233a21f8ba52a`](https://stellar.expert/explorer/testnet/tx/e69078a6cdf4eeffd72a9486ce1fb0904010f1474fdc4570fe8233a21f8ba52a) |
| 32 | issuer: freeze the user | 61752 | [`189519a1804b4d601e4252e89a4e433d833de95e1a2fbdcd517928623073692b`](https://stellar.expert/explorer/testnet/tx/189519a1804b4d601e4252e89a4e433d833de95e1a2fbdcd517928623073692b) | [`e3088d041ee2fc6fdfb1b665616ae9661c3e40e0f09da35404cd65533774c5b9`](https://stellar.expert/explorer/testnet/tx/e3088d041ee2fc6fdfb1b665616ae9661c3e40e0f09da35404cd65533774c5b9) |
| 33 | stranger: sync_freeze the frozen user | 6852 | [`9c66de37b392a1775fb9d1049dc95d11be41c2381c3b6c4e39603617c656cda5`](https://stellar.expert/explorer/testnet/tx/9c66de37b392a1775fb9d1049dc95d11be41c2381c3b6c4e39603617c656cda5) | [`c272f69fd6bdd7d5953a3099b33c656054b48a59cf46ae7879eaae77f3824280`](https://stellar.expert/explorer/testnet/tx/c272f69fd6bdd7d5953a3099b33c656054b48a59cf46ae7879eaae77f3824280) |
| 34 | frozen: repay 10 PTSI | 58422 | [`5dc1d89fea05c7136f425beb16e159f1854dcc49ac03cf8dbd4bcccebb9602ba`](https://stellar.expert/explorer/testnet/tx/5dc1d89fea05c7136f425beb16e159f1854dcc49ac03cf8dbd4bcccebb9602ba) | [`c6504a24f58cb87a0863b9194772c5532521c71b624cd2baefc8bddfd8fe8153`](https://stellar.expert/explorer/testnet/tx/c6504a24f58cb87a0863b9194772c5532521c71b624cd2baefc8bddfd8fe8153) |
| 35 | issuer: clawback 50 bonds from the vault | 3963 | [`f1a529137bec8b8d916c6a641bfcbb0fd59ff9a9368e2a24e087c1ef80ef5b14`](https://stellar.expert/explorer/testnet/tx/f1a529137bec8b8d916c6a641bfcbb0fd59ff9a9368e2a24e087c1ef80ef5b14) | [`1d6c60f30c2c54276add549eb1e1fccc399fb64b08d5f7a2b4aa9962c3df578f`](https://stellar.expert/explorer/testnet/tx/1d6c60f30c2c54276add549eb1e1fccc399fb64b08d5f7a2b4aa9962c3df578f) |
| 36 | stranger: sync_freeze books the loss | 68319 | [`e34f8f97256579b57d94272603a1ee52708e71edf19441f22c5ec83412f2b37e`](https://stellar.expert/explorer/testnet/tx/e34f8f97256579b57d94272603a1ee52708e71edf19441f22c5ec83412f2b37e) | [`4ce2827a6f0cf54856514fe8bdaed980864f76f9b71b0d87deceb89a1acc36e7`](https://stellar.expert/explorer/testnet/tx/4ce2827a6f0cf54856514fe8bdaed980864f76f9b71b0d87deceb89a1acc36e7) |
| 37 | healthy: withdraw 10 bonds | 12866 | [`7a10c60c6e09744e864bb41ecf0ba83b0a08032724994e1e9031808b249f9f0c`](https://stellar.expert/explorer/testnet/tx/7a10c60c6e09744e864bb41ecf0ba83b0a08032724994e1e9031808b249f9f0c) | [`b78724894a6f76580f41216fb28dfdca585b89bb74e70b81fd59a5677ab06349`](https://stellar.expert/explorer/testnet/tx/b78724894a6f76580f41216fb28dfdca585b89bb74e70b81fd59a5677ab06349) |
| 38 | issuer: unfreeze the user | 3747 | [`e5f97b90473a472af0cec3acb485227edf35b16f6e6c6b54314ce17cd8bb481e`](https://stellar.expert/explorer/testnet/tx/e5f97b90473a472af0cec3acb485227edf35b16f6e6c6b54314ce17cd8bb481e) | [`273a2540b38c4c3fedce68632ffd85088d6980baf6a8c6c9356e924673b5e411`](https://stellar.expert/explorer/testnet/tx/273a2540b38c4c3fedce68632ffd85088d6980baf6a8c6c9356e924673b5e411) |
| 39 | admin: release_position | 7859 | [`ab78581d644f268b3c93867b6bc451c2d5ef0b613a0542043d96fdef1866195a`](https://stellar.expert/explorer/testnet/tx/ab78581d644f268b3c93867b6bc451c2d5ef0b613a0542043d96fdef1866195a) | [`22c26160e0d5f645217f871197c4f55eba11f9f0ccf477f13814e99079d805f5`](https://stellar.expert/explorer/testnet/tx/22c26160e0d5f645217f871197c4f55eba11f9f0ccf477f13814e99079d805f5) |
| 40 | admin: set_exit_only true | 3854 | [`563f1bbd5d277ab936fcdbe7216364b001ba1ecfaa1b63aec0cb07cc915b642f`](https://stellar.expert/explorer/testnet/tx/563f1bbd5d277ab936fcdbe7216364b001ba1ecfaa1b63aec0cb07cc915b642f) | [`ed79806fc5734ccf5dc46ef47f75afcc53e7edce54793f1569a6f0bc206a1794`](https://stellar.expert/explorer/testnet/tx/ed79806fc5734ccf5dc46ef47f75afcc53e7edce54793f1569a6f0bc206a1794) |
| 41 | repay 10 PTSI in exit-only mode | 58423 | [`72387bc6ff57323d127bec413f64d1f9db4706850ff91442b88b52356ce7fdce`](https://stellar.expert/explorer/testnet/tx/72387bc6ff57323d127bec413f64d1f9db4706850ff91442b88b52356ce7fdce) | [`b9b11b08d517aa7423aa0c850472127f1a6d217978f715538ba6419788ae70b4`](https://stellar.expert/explorer/testnet/tx/b9b11b08d517aa7423aa0c850472127f1a6d217978f715538ba6419788ae70b4) |
| 42 | admin: set_exit_only false | 3854 | [`5704e72c6d298a3953bec407b35765419cb353227984745108942193c711963a`](https://stellar.expert/explorer/testnet/tx/5704e72c6d298a3953bec407b35765419cb353227984745108942193c711963a) | [`74e5bc4aac107d8ddbdf4d5401bdd32dcbd3329ec2ef59213af83c3aa61d3054`](https://stellar.expert/explorer/testnet/tx/74e5bc4aac107d8ddbdf4d5401bdd32dcbd3329ec2ef59213af83c3aa61d3054) |

What was read back:

| After step | Values |
|---|---|
| `agent_topup` | collateral 300 (from 200), debt 150 |
| `agent_repay` | collateral 300, debt 50 |
| The agent's `mint` and `withdraw` | both trapped, position unchanged |
| `sync_freeze` of the frozen user | state frozen, collateral 400, debt 100 |
| `clawback` of 50 bonds | `bonds_held` 50 below `bonds_expected` |
| `sync_freeze` that books the loss | frozen user's collateral 350; healthy user's 200, unchanged to the unit |
| Healthy `withdraw(10)` | collateral 190 |
| `release_position` | frozen user active, collateral 350, debt 90; `shortfall` 0, `bonds_held` = `bonds_expected` |
| `set_exit_only false` | `exit_only` false |

Rejected in simulation, so never submitted:

| Call | Error |
|---|---|
| A second `agent_topup(100)` the same day, with 150 per day | 15 `AgentLimitExceeded` |
| `agent_repay` after `revoke_agent` | 1 `NotAuthorized` |
| `mint` by the frozen user | 8 `PositionFrozen` |
| `withdraw` by the healthy user while the loss is unbooked | 309 `UnbookedLoss` |
| `deposit` in exit-only mode | 308 `ExitOnly` |

#### What the network showed

- `agent_topup` carries one authorization, the agent's own, with no
  sub-invocations: the vault calls `bond.transfer_from` as the spender, so
  nothing else needs a signature.
- `sync_freeze` carries no authorization. It cost 6852 stroops when it only
  stored the freeze and 68319 when it booked the loss.
- `set_agent` cost 219772 stroops, `agent_topup` 14863 and `agent_repay` 60550.

### Reproduce

`scripts/deploy-vault.sh --fresh` builds the four contracts, deploys a new PTSI
and vault, names the vault and rewrites their entries in
`deployments/testnet.json`. Without `--fresh` it refuses to replace recorded
ones; the replaced pair stays under `superseded.contracts`. `pnpm path:testnet`
then runs every section with new accounts. The last
section needs the identity `potosi-issuer` (bond issuer and vault admin) and is
skipped, saying so, without it. Running `scripts/deploy-price.sh` again rewrites
the whole deployment file, so the `bond`, `ptsi` and `vault` entries have to be
recorded again.
