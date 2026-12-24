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

The price contract (`contracts/price`), with the report limits, deployed on
Stellar testnet. **No real oracle is read.** The three oracles are our own test
contracts (`contracts/test-oracle`), and every official value is published by
our own script.

| | |
|---|---|
| Network | Stellar testnet (`Test SDF Network ; September 2015`) |
| Date | 2026-12-24 (UTC) |
| Contract ID | [`CAMZWJNXU4IBIOBXMM4PNNDSLVVLGZQH72YQPNQGS6SUC64B5MCXF3NX`](https://stellar.expert/explorer/testnet/contract/CAMZWJNXU4IBIOBXMM4PNNDSLVVLGZQH72YQPNQGS6SUC64B5MCXF3NX) |
| Wasm SHA-256 | `2be3820b962d2e31c5b19d091cadbfb3604ebed234c7ddcd401106da18275d00` |
| Test oracle Wasm SHA-256 | `67b28f01356c39d5a7cd166423f4b06680e5865a6ef8f40738e223ef489e5aae` |

The deployed Wasm is what the current `contracts/price` builds
(`pnpm wasm:hashes`).

### Test oracles

| Stands in for | Contract ID | Decimals | Spread |
|---|---|---:|---:|
| Reflector | [`CBBLZT76BDNJBG5F5VUFQGRD5TZFNA6UJOEIQ425Q73AORLCWSHW5DE3`](https://stellar.expert/explorer/testnet/contract/CBBLZT76BDNJBG5F5VUFQGRD5TZFNA6UJOEIQ425Q73AORLCWSHW5DE3) | 7 | -0.02% |
| RedStone | [`CBFG5FNLJKIR5ZTWHNJW72JH2TUCWT3Z274AM3WM74WE44NTNFQJFJYP`](https://stellar.expert/explorer/testnet/contract/CBFG5FNLJKIR5ZTWHNJW72JH2TUCWT3Z274AM3WM74WE44NTNFQJFJYP) | 8 | 0 |
| Chainlink | [`CDN3QL2A5FZC7NDYBCIG5Q7C7G2VYOXNON7TMEDW54CTR6WUG6SQQRJJ`](https://stellar.expert/explorer/testnet/contract/CDN3QL2A5FZC7NDYBCIG5Q7C7G2VYOXNON7TMEDW54CTR6WUG6SQQRJJ) | 14 | +0.03% |

### Accounts

| Identity | Role | Public key |
|---|---|---|
| `potosi-issuer` | admin of the price contract and the test oracles | `GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA` |
| `potosi-reporter` | reporter | `GA6ZN5UFMQZLETN7DF5PUBMVGGRYC2CQ5LITP4RQCCOXU7DE4CZ6UBTK` |
| `potosi-alice` | used as the non-reporter | `GC6FJ2F6WKP3E4AWU5EEJYIJ5VOSMAEDBOUJFKXPQCLJVQA2NW4VAZOG` |

### Constructor arguments

Admin `potosi-issuer`, reporter `potosi-reporter`, the default parameters of
`lib/potosi/params.ts` (now with `min_report_gap_secs` 3600), the three test
oracles, asset `Other("TBOND")`, first official value 10850000 (1.0850000) at
ledger time 1798151269. `params()` read back after the deployment:
`accrual_rate_per_day` 800, `min_report_gap_secs` 3600, `max_nav_jump_bps` 100,
`max_deviation_bps` 50 and the other defaults.

### Deployment

| Step | Call | Result | Transaction |
|---|---|---|---|
| Deploy Reflector stand-in | `__constructor` | Success | [`6fbd798059253d0e23b0e304b47ac332a4d30ba18eb37159c917b3f4905c8c5c`](https://stellar.expert/explorer/testnet/tx/6fbd798059253d0e23b0e304b47ac332a4d30ba18eb37159c917b3f4905c8c5c) |
| Set it | `set_price` | Success | [`02a072363ec5839ff896e207cd85612e37bb061f08d70860b78374e57dbccbe2`](https://stellar.expert/explorer/testnet/tx/02a072363ec5839ff896e207cd85612e37bb061f08d70860b78374e57dbccbe2) |
| Deploy RedStone stand-in | `__constructor` | Success | [`7501e55f6b765859b8f909cd780e2cd1704efb629c212dddd9030e4ed3595232`](https://stellar.expert/explorer/testnet/tx/7501e55f6b765859b8f909cd780e2cd1704efb629c212dddd9030e4ed3595232) |
| Set it | `set_price` | Success | [`a5b1b12ffe6df8ace8336952db3f499a985ce1cc6ff657f1f052617670beefdd`](https://stellar.expert/explorer/testnet/tx/a5b1b12ffe6df8ace8336952db3f499a985ce1cc6ff657f1f052617670beefdd) |
| Deploy Chainlink stand-in | `__constructor` | Success | [`ed9cb009958f2a7aad0231aa104ea9c8995450870499035473c57a5226af109d`](https://stellar.expert/explorer/testnet/tx/ed9cb009958f2a7aad0231aa104ea9c8995450870499035473c57a5226af109d) |
| Set it | `set_price` | Success | [`37c6f33a29a1155963b9584a25796b4ae3b7e798e35b6c1f633c912a6220aa42`](https://stellar.expert/explorer/testnet/tx/37c6f33a29a1155963b9584a25796b4ae3b7e798e35b6c1f633c912a6220aa42) |
| Upload price Wasm | upload | Success | [`494a69b3e0fda82e32c96034b3f1917b0500e3380e30728a38cb955a5e4ddef1`](https://stellar.expert/explorer/testnet/tx/494a69b3e0fda82e32c96034b3f1917b0500e3380e30728a38cb955a5e4ddef1) |
| Deploy price contract | `__constructor` | Success | [`090881d56ea3d8d2aef1e4cd20f7a25c66e5961db66085dc671b90f56e16a8f8`](https://stellar.expert/explorer/testnet/tx/090881d56ea3d8d2aef1e4cd20f7a25c66e5961db66085dc671b90f56e16a8f8) |

The test oracle Wasm was already installed, so it was not uploaded again.

### First run of the reporter

`node scripts/report-nav.ts --once` found USTRY's newest mainnet value
(1.08462300 of 2026-12-24T11:44:10Z) older than the deployment's starting value,
reported nothing and refreshed the three stand-ins:

| Stand-in | Transaction |
|---|---|
| Reflector | [`c906079f254c8d48579a56a693e1f4633f37cea4f4f65cdc1781fa90b25c0610`](https://stellar.expert/explorer/testnet/tx/c906079f254c8d48579a56a693e1f4633f37cea4f4f65cdc1781fa90b25c0610) |
| RedStone | [`c4a475bd268cfa9a3f55fdbc4c23d4b6642d12fa65f94289a5dc482982342392`](https://stellar.expert/explorer/testnet/tx/c4a475bd268cfa9a3f55fdbc4c23d4b6642d12fa65f94289a5dc482982342392) |
| Chainlink | [`8d9b1cbee289345ede41aef5c1dc5fe59e80f9934578939b88c01c260863c394`](https://stellar.expert/explorer/testnet/tx/8d9b1cbee289345ede41aef5c1dc5fe59e80f9934578939b88c01c260863c394) |

The report limits were exercised on separate contracts
([security demo](#security-demo)).

### The first price contract

`CC7XWBQGQ356VGBJXWDWHJH6DV4CF56IHCSIUNLYYW4GR3Z57LCF5XIC`, Wasm `e1ce1fbe02115c4bd0bb76a06dd3782ada4718e0cb79b727a5ed873b1a35fcdc` built from
commit `3d6ac20`, without the report limits. No longer used; it is listed under
`superseded.contracts` in `deployments/testnet.json` with its stand-ins. These
are the runs made on it, all successful except the one marked as failed.

#### Scenario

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

#### Accrual rate lowered

On 2026-12-24 `scripts/set-price-params.sh --send`, signed by `potosi-issuer`,
changed `accrual_rate_per_day` from 1000 to 800 with `set_params`. The other
parameters were sent back unchanged, and `params()` then returned exactly what
was sent. Why: [accrual.md](accrual.md). Transaction:
[`5edb322adf03cb5c8980e1b8c466723313e2cade51ed158518cdf1bf08be0e98`](https://stellar.expert/explorer/testnet/tx/5edb322adf03cb5c8980e1b8c466723313e2cade51ed158518cdf1bf08be0e98).

#### Oracle readings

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
value. `--fresh` replaces recorded contracts. The readings stay usable for 2 hours, so without a new run of the script
`oracle_median` and `mint_price` fail with `Error(Contract, #7)`.

## PTSI and vault

PTSI (`contracts/ptsi`) and the vault (`contracts/vault`) with freeze handling,
the agent permission, the 30-day storage lifetime, `settle` and a close line at 92%
of the bonds' value, wired to the test bond, which was not redeployed, and to
the price contract above. PTSI holds no value.

| | |
|---|---|
| Date | 2026-12-24 (UTC) |
| PTSI contract ID | [`CD2OXLLM3S7WL6Y65XDIVFRNW4TNKYFCQIQFV7AEIRQUSGCV4JPVZEKX`](https://stellar.expert/explorer/testnet/contract/CD2OXLLM3S7WL6Y65XDIVFRNW4TNKYFCQIQFV7AEIRQUSGCV4JPVZEKX) |
| PTSI Wasm SHA-256 | `0233fab84dd40c9033bc36044839109a1b8972ae8e64c3336e78f3d7b9b77c72` (14,117 bytes) |
| Vault contract ID | [`CDNL7T5L3H7SNPK4GFJ2RWDURP3UH3LKNMPL3R2P6BELQ52EHMJG655S`](https://stellar.expert/explorer/testnet/contract/CDNL7T5L3H7SNPK4GFJ2RWDURP3UH3LKNMPL3R2P6BELQ52EHMJG655S) |
| Vault Wasm SHA-256 | `5b22076779ef8c6300d445edff5533d1f88b44a8c5a76136d492ba2a7228cb58` (43,926 bytes) |
| Admin of both | `potosi-issuer`, `GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA` |

For both contracts, the hash of the built file and the one reported by
`stellar contract info hash` are the same.

**Superseded.** No longer used, and also listed under `superseded` in
`deployments/testnet.json`:

- PTSI `CDBAWJLVW4XGDXLWWXHE7QKU643G5NDIY3BO7YHGQONZMRZ3O5HB5T6F` and vault
  `CB7VIP7GW3ED7JQCDGLTLOSKMZKLDQYR6HS73IMFSCQJOY4XZXI3EZU7`: no `settle`, on the price
  contract without report limits.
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
| Deploy PTSI | `__constructor` | 34629 | [`ff87ac911303a87eae548b0d5b3fa5ab28c464b6ac0f3c32b072f7e0ddd3833a`](https://stellar.expert/explorer/testnet/tx/ff87ac911303a87eae548b0d5b3fa5ab28c464b6ac0f3c32b072f7e0ddd3833a) |
| Upload vault Wasm | upload | 26942688 | [`d7069240314d2f27ccd55346d3eb5f60c76792cadc0c3bf62070d0d54d109744`](https://stellar.expert/explorer/testnet/tx/d7069240314d2f27ccd55346d3eb5f60c76792cadc0c3bf62070d0d54d109744) |
| Deploy the vault | `__constructor` | 113748 | [`02513e02b01bf27b7d67b3d843d06814f1def1710a2679fb2aef8ccc12859d69`](https://stellar.expert/explorer/testnet/tx/02513e02b01bf27b7d67b3d843d06814f1def1710a2679fb2aef8ccc12859d69) |
| Name the vault in PTSI | `set_vault` | 130501 | [`afe9145ef1004145fd0a24f0c465ab5589e24ce7a3262ef605a9cd88d630681e`](https://stellar.expert/explorer/testnet/tx/afe9145ef1004145fd0a24f0c465ab5589e24ce7a3262ef605a9cd88d630681e) |

The PTSI Wasm did not change, so it was not uploaded again. It was uploaded by
[`2b5688770470ef6ff64c91782deb8ccc87bc268bfd32bf4c79ccf2a22237af2a`](https://stellar.expert/explorer/testnet/tx/2b5688770470ef6ff64c91782deb8ccc87bc268bfd32bf4c79ccf2a22237af2a).

### First deposit

The first `deposit` after this deployment cost **88578709 stroops (8.86 XLM)**.
It was the market maker's, while moving the [swap market](markets.md) to this
PTSI. With the first contracts, which extended storage to the network's maximum,
it cost 458066967 (45.8 XLM).

| Call | Fee (stroops) | Transaction |
|---|---:|---|
| `deposit(564)`, the first | 88578709 | [`3f4bb207f5d0234747bc2768a32b05d233a0ece593043afdeb0c77d0fb53eb22`](https://stellar.expert/explorer/testnet/tx/3f4bb207f5d0234747bc2768a32b05d233a0ece593043afdeb0c77d0fb53eb22) |
| `mint(500)` | 87941 | [`205f0c6362f399fa8345056b0d6ffaded8f6bbee7c97b541cdc1fc8b498581d3`](https://stellar.expert/explorer/testnet/tx/205f0c6362f399fa8345056b0d6ffaded8f6bbee7c97b541cdc1fc8b498581d3) |

Later deposits cost 159646.

### Scripted path

One complete run of `pnpm path:testnet`, with new accounts. Amounts are in
bonds and PTSI; the calls pass them with 7 decimals. The mint price was
1.0850000 and the limit 9000 bps.

#### User path

The run used `potosi-path-80b5fe` (`GBSNCRFUQAXLKTZJATSYISUTERZLNHR77IFOJFT4Q6EK6LZD4FQGTGHO`).

| # | Step | Fee (stroops) | Transaction |
|---|---|---:|---|
| 1 | faucet 1,100 TBOND | 87804 | [`3a077fc4e030f12f56ba001eab72b82effc4c8326288d85ec5f3a9ca011c4ee4`](https://stellar.expert/explorer/testnet/tx/3a077fc4e030f12f56ba001eab72b82effc4c8326288d85ec5f3a9ca011c4ee4) |
| 2 | deposit 1,000 bonds | 159646 | [`96681843d44130ed4cdf0a5521b7006752fb6cac5fe54bc2a6e0c05587b50c7d`](https://stellar.expert/explorer/testnet/tx/96681843d44130ed4cdf0a5521b7006752fb6cac5fe54bc2a6e0c05587b50c7d) |
| 3 | mint 500 PTSI | 28906 | [`9f9b8161134faf36e4daaf079bd82f9ebacab12464585d64c891d470438f3618`](https://stellar.expert/explorer/testnet/tx/9f9b8161134faf36e4daaf079bd82f9ebacab12464585d64c891d470438f3618) |
| 4 | pay 100 PTSI to potosi-bob | 29197 | [`3864c83689229c2d1ce3c67ebb1cdef6fbb536c631dc5cfbd2aa3f95b859369e`](https://stellar.expert/explorer/testnet/tx/3864c83689229c2d1ce3c67ebb1cdef6fbb536c631dc5cfbd2aa3f95b859369e) |
| 5 | sell 50 bonds | 64412 | [`5b84d019baacd947f5872c2200199c76d4f04830507311ba7d0b26f6794ccfeb`](https://stellar.expert/explorer/testnet/tx/5b84d019baacd947f5872c2200199c76d4f04830507311ba7d0b26f6794ccfeb) |
| 6 | redeem 20 PTSI | 13726 | [`f9df4fa21d80f82c5ecff1bbfb7a2e9cb48ba0461f467e19db5a0f0d04c40e7d`](https://stellar.expert/explorer/testnet/tx/f9df4fa21d80f82c5ecff1bbfb7a2e9cb48ba0461f467e19db5a0f0d04c40e7d) |
| 7 | repay its whole balance | 9872 | [`e716e19cb5616557627fba6aaa91b9ba8c07ad76ab1f08308e63239a20d68282`](https://stellar.expert/explorer/testnet/tx/e716e19cb5616557627fba6aaa91b9ba8c07ad76ab1f08308e63239a20d68282) |
| 8 | withdraw 931 bonds | 12893 | [`e2a4698292629971e4d0c98c1d49a8cf362add0e654fcd99aef29852296b2e46`](https://stellar.expert/explorer/testnet/tx/e2a4698292629971e4d0c98c1d49a8cf362add0e654fcd99aef29852296b2e46) |
| 9 | **Failed on chain**: deposit for potosi-alice signed by potosi-bob | 13268 | [`98d3e62b582e34bdd7673b1b430dbd0cb62be09489a78e5dbd23e1429edb429f`](https://stellar.expert/explorer/testnet/tx/98d3e62b582e34bdd7673b1b430dbd0cb62be09489a78e5dbd23e1429edb429f) |

The last step is a `deposit` for `potosi-alice` signed by `potosi-bob` alone.
In that run: 54.1415648 PTSI for 50 bonds sold, 18.4147244 bonds for 20 PTSI
redeemed, and a `withdraw` of 931 bonds that left 69 against a debt of
65.8584352.

Rejected in simulation, so never submitted:

| Call | Error |
|---|---|
| `mint` one unit above the limit | 4 `AboveLimit` |
| `repay` one unit more than the debt | 11 `RepayExceedsDebt` |
| `withdraw` one unit more than the collateral | 10 `InsufficientCollateral` |
| `deposit` of zero | 2 `InvalidAmount` |
| `redeem_from` 1 PTSI while the reserve covers it | 307 `ReserveSufficient` |

After it: `totals` {"collateral":"8580000000","debt":"7658584352","reserve":"315852756","sold":"341415648","surplus":"0"}, `health` {"bonds_expected":"8895852756","bonds_held":"8895852756","frozen":false,"shortfall":"0"}.

#### Close line

The script reads `config()` and stops unless `close_ltv_bps` is 9200. A new
account, here `potosi-close-user-4e757b` (`GBHPUS3CORGXMZBMWX4LOHIXRDTWQJ3CPJSOCTOHWT4VJUYTYS76CIBJ`), then borrows the most the limit allows,
97.6500000 PTSI against 100 bonds, and `potosi-bob` calls `close` on it.

| # | Step | Fee (stroops) | Transaction |
|---|---|---:|---|
| 10 | user: faucet 200 TBOND | 87804 | [`142039596ac65e965bb94c70936c9a1f3f08ebf3f2baaa54fc85d32032f97541`](https://stellar.expert/explorer/testnet/tx/142039596ac65e965bb94c70936c9a1f3f08ebf3f2baaa54fc85d32032f97541) |
| 11 | user: deposit 100 bonds | 159646 | [`19f6b196bdc0f0da675fffd9385e5319b78ed06763e8a3ea715e03e76ccd38e4`](https://stellar.expert/explorer/testnet/tx/19f6b196bdc0f0da675fffd9385e5319b78ed06763e8a3ea715e03e76ccd38e4) |
| 12 | user: mint the most the limit allows | 28905 | [`405fb5f4b8271a569b70a1596df830b61cf42c35c768729a45d78011f4eee1cf`](https://stellar.expert/explorer/testnet/tx/405fb5f4b8271a569b70a1596df830b61cf42c35c768729a45d78011f4eee1cf) |
| 13 | potosi-bob: `close` the healthy position | 6062 | [`035e337555878aa48ebdbdce89bd683bf0f5ac0dc13cb8c547c2734d9262158b`](https://stellar.expert/explorer/testnet/tx/035e337555878aa48ebdbdce89bd683bf0f5ac0dc13cb8c547c2734d9262158b) |
| 14 | user: repay everything | 58708 | [`6c793835a4e2aa93f3d22fcba43aa229d4efbbd85bb137a5097ea9e6dfc6a99d`](https://stellar.expert/explorer/testnet/tx/6c793835a4e2aa93f3d22fcba43aa229d4efbbd85bb137a5097ea9e6dfc6a99d) |
| 15 | user: withdraw everything | 11141 | [`b40bd3cc61efc6452b38b30b051e9b053471d400f40dd27380d32a260dce0181`](https://stellar.expert/explorer/testnet/tx/b40bd3cc61efc6452b38b30b051e9b053471d400f40dd27380d32a260dce0181) |

After the `close`, `over_limit_since` was empty, the debt and the collateral were
unchanged: the position was at the borrowing limit, under the close line, so no
clock started. A position over the line was not produced on these contracts; it was on
separate ones ([security demo](#security-demo)).

#### Agent and freeze

The run used `potosi-agent-user-b48899` (`GAKHAFRRF7MIKW4HGN43IVER7RIVQGU6QFWX6ZBH7GXGHR5PY6MSD655`) with the agent `potosi-agent-2a954c` (`GBUZZZO6RSBUADBI75FJRSRSSU3LJ2G4LSEMFPLOUY5PEWJONE5FEKON`); then
`potosi-frozen-54d1ac` (`GCIIXK6P7OMTBBP5SCFNYKEAV5HFLTOFB6BURQIOOXR4GTIPMNYEXKJ4`), `potosi-healthy-ace8d9` (`GALHYSOK3CRIBHKRLJIEUQIFEYITX5ACACT4PGXQTCWWVCKZWVXMOAFA`) and `potosi-stranger-61274c` (`GB3PMGTCQB5XRLOHB5IWNHR7Y3FI6PS6YJMB4QRO54B4BEZWOHYECAKF`).

| # | Step | Fee (stroops) | Transaction |
|---|---|---:|---|
| 16 | user: faucet 300 TBOND | 87804 | [`33ecbe84a5f01dbf81ec36e64a13b0d404c0df57643b0d11ca3395212041e037`](https://stellar.expert/explorer/testnet/tx/33ecbe84a5f01dbf81ec36e64a13b0d404c0df57643b0d11ca3395212041e037) |
| 17 | user: deposit 200 bonds | 159646 | [`b2ca77e918b0bb30a9a8cd18305ee58a3e2c77df2f457d0e6ca3ac17b3005757`](https://stellar.expert/explorer/testnet/tx/b2ca77e918b0bb30a9a8cd18305ee58a3e2c77df2f457d0e6ca3ac17b3005757) |
| 18 | user: mint 150 PTSI | 28905 | [`939fcf65981823ecfc2f6ea2ee9a9da85720edad18168c465c683b69042eddea`](https://stellar.expert/explorer/testnet/tx/939fcf65981823ecfc2f6ea2ee9a9da85720edad18168c465c683b69042eddea) |
| 19 | user: set_agent, 100 per operation, 150 per day, one hour | 219773 | [`1683cc67721d52806c714cf2b36713bbb7620cfa140529d7d3ca6d7a1c9c243b`](https://stellar.expert/explorer/testnet/tx/1683cc67721d52806c714cf2b36713bbb7620cfa140529d7d3ca6d7a1c9c243b) |
| 20 | user: allow the vault 200 TBOND at the bond | 8004 | [`11864f7794174585f2d95ba534dd234037c48f3095ba3581072445a9f6537ab2`](https://stellar.expert/explorer/testnet/tx/11864f7794174585f2d95ba534dd234037c48f3095ba3581072445a9f6537ab2) |
| 21 | agent: agent_topup 100 bonds | 14864 | [`399a96094c1c58cab539df35b3d47becfd43539db6b3f68033d0cffd50cdf77a`](https://stellar.expert/explorer/testnet/tx/399a96094c1c58cab539df35b3d47becfd43539db6b3f68033d0cffd50cdf77a) |
| 22 | agent: agent_repay 100 PTSI | 60551 | [`1e7060cfc96228367ee11390055480b5d811243598f89a5270810a47f54b1f00`](https://stellar.expert/explorer/testnet/tx/1e7060cfc96228367ee11390055480b5d811243598f89a5270810a47f54b1f00) |
| 23 | **Failed on chain**: the agent calls mint for the user | 15008 | [`524eb6b3f325bdb6da667b00989c8d0a0b6ba6bc163557f0fa4245cb29395e86`](https://stellar.expert/explorer/testnet/tx/524eb6b3f325bdb6da667b00989c8d0a0b6ba6bc163557f0fa4245cb29395e86) |
| 24 | **Failed on chain**: the agent calls withdraw for the user | 14665 | [`4f89d333fc73b3ea1afba64c5d5a990aca6cc9fc7414c7395200820252c2d6d7`](https://stellar.expert/explorer/testnet/tx/4f89d333fc73b3ea1afba64c5d5a990aca6cc9fc7414c7395200820252c2d6d7) |
| 25 | user: revoke_agent | 3934 | [`c9cf2f092c16ca551f1083f1557db65e46e96166726c858afaec92ca9b83c488`](https://stellar.expert/explorer/testnet/tx/c9cf2f092c16ca551f1083f1557db65e46e96166726c858afaec92ca9b83c488) |
| 26 | frozen: faucet 500 TBOND | 87804 | [`6d609f00a2ceb277e2cf0406187f0c2aa2d4cd9419700aa5c71507ca3cdc9996`](https://stellar.expert/explorer/testnet/tx/6d609f00a2ceb277e2cf0406187f0c2aa2d4cd9419700aa5c71507ca3cdc9996) |
| 27 | frozen: deposit 400 bonds | 159646 | [`2ce1e81bc8bede57d9a93c0dac109c966eac1e29d462df28dcb9f73b04589c03`](https://stellar.expert/explorer/testnet/tx/2ce1e81bc8bede57d9a93c0dac109c966eac1e29d462df28dcb9f73b04589c03) |
| 28 | frozen: mint 100 PTSI | 28906 | [`3c41a53c9cb223818f62732bbb47e1f037edc631a27b90e538f9658f09a3c06d`](https://stellar.expert/explorer/testnet/tx/3c41a53c9cb223818f62732bbb47e1f037edc631a27b90e538f9658f09a3c06d) |
| 29 | healthy: faucet 300 TBOND | 87804 | [`ca4be040dc538b7bde404b5daabbbd149465f83df63409750909439ce0ba92fa`](https://stellar.expert/explorer/testnet/tx/ca4be040dc538b7bde404b5daabbbd149465f83df63409750909439ce0ba92fa) |
| 30 | healthy: deposit 200 bonds | 159646 | [`a94da46145ba61b522e06d606cc6e07f58931d537372762d059b18d855b5d654`](https://stellar.expert/explorer/testnet/tx/a94da46145ba61b522e06d606cc6e07f58931d537372762d059b18d855b5d654) |
| 31 | healthy: mint 50 PTSI | 28905 | [`08cf97bbe54a7f648d513ead7d23f1bf9e21f1982b18f80ca72adec16e9bbd7d`](https://stellar.expert/explorer/testnet/tx/08cf97bbe54a7f648d513ead7d23f1bf9e21f1982b18f80ca72adec16e9bbd7d) |
| 32 | issuer: freeze the user | 61752 | [`6c44217c6d64570fb346afed0ba3ced74f209a087917133b9f339df45b5b3b7d`](https://stellar.expert/explorer/testnet/tx/6c44217c6d64570fb346afed0ba3ced74f209a087917133b9f339df45b5b3b7d) |
| 33 | stranger: sync_freeze the frozen user | 6853 | [`190014bc85259db1f1b305f6f67431724dcc1fe727b4aa12d07f50813c905c14`](https://stellar.expert/explorer/testnet/tx/190014bc85259db1f1b305f6f67431724dcc1fe727b4aa12d07f50813c905c14) |
| 34 | frozen: repay 10 PTSI | 58423 | [`4c04aa51bb22f2789982a2f09d0c2d8ac7f217f129d49f0347684adf5ed86835`](https://stellar.expert/explorer/testnet/tx/4c04aa51bb22f2789982a2f09d0c2d8ac7f217f129d49f0347684adf5ed86835) |
| 35 | issuer: clawback 50 bonds from the vault | 3963 | [`626fac33be297a2c3912c2c087cc2ce55dce4fa8bd3e22793fcc5eba888584d7`](https://stellar.expert/explorer/testnet/tx/626fac33be297a2c3912c2c087cc2ce55dce4fa8bd3e22793fcc5eba888584d7) |
| 36 | stranger: sync_freeze books the loss | 68320 | [`6b5f40aa83c96edee4ef04b088b54351ee14c91a732d7f85f56f2d0fe58a374f`](https://stellar.expert/explorer/testnet/tx/6b5f40aa83c96edee4ef04b088b54351ee14c91a732d7f85f56f2d0fe58a374f) |
| 37 | healthy: withdraw 10 bonds | 12893 | [`1ff9ab8f0cfd5211d901b1cb50e1222e7b79629ea853ec1ac15e759df900ea32`](https://stellar.expert/explorer/testnet/tx/1ff9ab8f0cfd5211d901b1cb50e1222e7b79629ea853ec1ac15e759df900ea32) |
| 38 | issuer: unfreeze the user | 3747 | [`340b0563d6a36870c73362115208286e4d4d678d4c30d9ab250b34df6501e9a3`](https://stellar.expert/explorer/testnet/tx/340b0563d6a36870c73362115208286e4d4d678d4c30d9ab250b34df6501e9a3) |
| 39 | admin: release_position | 7860 | [`cc14518ec2b44375923e2f7565b9d975b4dc6c27c5b10e0d1df67e1908db6e0d`](https://stellar.expert/explorer/testnet/tx/cc14518ec2b44375923e2f7565b9d975b4dc6c27c5b10e0d1df67e1908db6e0d) |
| 40 | admin: set_exit_only true | 3855 | [`82d22be57f4bd83a4159319983aa724be8c824588dce05f20245fd8b4196c352`](https://stellar.expert/explorer/testnet/tx/82d22be57f4bd83a4159319983aa724be8c824588dce05f20245fd8b4196c352) |
| 41 | repay 10 PTSI in exit-only mode | 58424 | [`971aa2a08c939760d3bddf6a192026a3603fbd53947a5a105f9566999d4a71f1`](https://stellar.expert/explorer/testnet/tx/971aa2a08c939760d3bddf6a192026a3603fbd53947a5a105f9566999d4a71f1) |
| 42 | admin: set_exit_only false | 3855 | [`5f810cafe0dd1ae435e315ba2a0fa9e408e2b036f9f5e4b63882c8f41605b508`](https://stellar.expert/explorer/testnet/tx/5f810cafe0dd1ae435e315ba2a0fa9e408e2b036f9f5e4b63882c8f41605b508) |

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
- `sync_freeze` carries no authorization. It cost 6853 stroops when it only
  stored the freeze and 68320 when it booked the loss.
- `set_agent` cost 219773 stroops, `agent_topup` 14864 and `agent_repay` 60551.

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

## Security demo

`pnpm security:demo` ran on 2026-12-24 on contracts of its own, deployed from
the recorded Wasm with a throwaway admin. The shared contracts were not touched.
The full output, with every transaction, is in
[evidence/security-demo.txt](evidence/security-demo.txt); what it shows and what
it shortens is in [security.md](security.md#shown-on-testnet).
