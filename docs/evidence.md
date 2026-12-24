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

For all four contracts, the hash of the built file and the one reported by
`stellar contract info hash --id` are the same. The transactions below were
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

The PTSI token (`contracts/ptsi`) and the vault (`contracts/vault`) deployed on
Stellar testnet, using the test bond and the price contract above. The money is
test money: the bond is a stand-in and the oracles are our own contracts.

| | |
|---|---|
| Network | Stellar testnet (`Test SDF Network ; September 2015`) |
| Date | 2026-12-24 (UTC) |
| PTSI contract ID | [`CBWTG7L6Z4FBUMIGAI4GFQVVBJP6ZFACN2O72HFPQLSURZNCAIA6ZGPH`](https://stellar.expert/explorer/testnet/contract/CBWTG7L6Z4FBUMIGAI4GFQVVBJP6ZFACN2O72HFPQLSURZNCAIA6ZGPH) |
| PTSI Wasm SHA-256 | `9a163e852145744b6d2735258ab1d9ecc58a1ee100a4ddab2ed2ab13dde8b967` (14,108 bytes) |
| Vault contract ID | [`CDPZA22OSJPFXAS4WTPGEGYVNLR5OOSMEDRCWBSCM7IDMA3A52EGX26D`](https://stellar.expert/explorer/testnet/contract/CDPZA22OSJPFXAS4WTPGEGYVNLR5OOSMEDRCWBSCM7IDMA3A52EGX26D) |
| Vault Wasm SHA-256 | `f493dc203caf13a15f44919ea369935d7efd7449f2e1c21af47c6a48e4e4a4a0` (27,600 bytes) |
| Admin of both | `potosi-issuer`, `GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA` |

For both contracts, the hash of the built file and the one reported by
`stellar contract info hash` are the same. Every transaction below was looked up
on `horizon-testnet.stellar.org`: all are successful except the one marked as
failed.

### Constructor arguments

PTSI: admin `potosi-issuer`. Vault: admin `potosi-issuer`, the test bond, PTSI,
the price contract, and `account_cap` 1000000000000 (100,000 PTSI),
`total_cap` 100000000000000 (10,000,000 PTSI), `sell_fee_bps` 20,
`redeem_fee_bps` 10, `redeem_from_min_ltv_bps` 8000, `close_bonus_bps` 200,
`close_delay_secs` 86400.

### Deployment

| Step | Call | Fee (stroops) | Transaction |
|---|---|---:|---|
| Upload PTSI Wasm | upload | 7712022 | [`4b785dc8a38e805d86b19b51268c425a16209df15f97d936313524680e09690f`](https://stellar.expert/explorer/testnet/tx/4b785dc8a38e805d86b19b51268c425a16209df15f97d936313524680e09690f) |
| Deploy PTSI | `__constructor` | 34629 | [`9abc3d97a25ee867e6e382c2e113e503db5e06b49c68b33fbb8d78d380b16d71`](https://stellar.expert/explorer/testnet/tx/9abc3d97a25ee867e6e382c2e113e503db5e06b49c68b33fbb8d78d380b16d71) |
| Upload vault Wasm | upload | 18495526 | [`678289ccf23219c1b7b8ef6705e3b42a6c46241928b9257fee2fb15310ad10af`](https://stellar.expert/explorer/testnet/tx/678289ccf23219c1b7b8ef6705e3b42a6c46241928b9257fee2fb15310ad10af) |
| Deploy the vault | `__constructor` | 102632 | [`a2bb92e2dae923bb778687ad7e0473345029c88a0732c0b51aec0aa873ba5beb`](https://stellar.expert/explorer/testnet/tx/a2bb92e2dae923bb778687ad7e0473345029c88a0732c0b51aec0aa873ba5beb) |
| Name the vault in PTSI | `set_vault` | 190403695 | [`68d34e18b984ba447dd9565df456d577fd6be0f835fa665021412b4bae36ac51`](https://stellar.expert/explorer/testnet/tx/68d34e18b984ba447dd9565df456d577fd6be0f835fa665021412b4bae36ac51) |

### User path

One run of `scripts/run-path.ts` with a new account, `potosi-path-7aaff0`
(`GBSVKSGI5XUQYGSWSFHLWBSEGBHS7FQTROKSC4U2VLVRIOII6AN6D2XS`). Amounts are shown in bonds and PTSI; the calls pass them with 7
decimals. The mint price was 1.0850051 and the limit 9000 bps.

| # | Call | Result | Fee (stroops) | Transaction |
|---|---|---|---:|---|
| 1 | `bond.faucet(user, 1100 TBOND)` | Wallet 1100 bonds | 87804 | [`7c8ccbb86d32c4f20674973e3ed844444f80a43ee71cc88effd97f6b06f4d172`](https://stellar.expert/explorer/testnet/tx/7c8ccbb86d32c4f20674973e3ed844444f80a43ee71cc88effd97f6b06f4d172) |
| 2 | `deposit(1000)` | Wallet 100 bonds, collateral 1000 | 458066967 | [`e37d429c010e77431088e25018bf8bc25642a3e2be966b579d9840ae306d30ab`](https://stellar.expert/explorer/testnet/tx/e37d429c010e77431088e25018bf8bc25642a3e2be966b579d9840ae306d30ab) |
| 3 | `mint(500)` | Wallet 500 PTSI, debt 500 | 40139 | [`6c510fbd9fb724b65a5b0b71369340fc9f77a65416c9019eb610172069d613ff`](https://stellar.expert/explorer/testnet/tx/6c510fbd9fb724b65a5b0b71369340fc9f77a65416c9019eb610172069d613ff) |
| 4 | `pay(potosi-bob, 100)` | potosi-bob +100 PTSI, debt 600 | 64440 | [`2c4db2104193dd75aac01264634c291acb22c59fb244e6e3329ff92115ab754f`](https://stellar.expert/explorer/testnet/tx/2c4db2104193dd75aac01264634c291acb22c59fb244e6e3329ff92115ab754f) |
| 5 | `sell(50 bonds)` | 54.1418093 PTSI received, wallet 50 bonds | 111413 | [`12d9849a356bf0915275a474166cbba82348b63ef2ed3c93541be00516028669`](https://stellar.expert/explorer/testnet/tx/12d9849a356bf0915275a474166cbba82348b63ef2ed3c93541be00516028669) |
| 6 | `redeem(20 PTSI)` | 20 PTSI burned, 18.4146412 bonds received | 13493 | [`99b6d1fcf348325a94cb79540e646dd83b29190d730a76854633fcb13c0b7c03`](https://stellar.expert/explorer/testnet/tx/99b6d1fcf348325a94cb79540e646dd83b29190d730a76854633fcb13c0b7c03) |
| 7 | `repay(534.1418093)` (its whole balance) | Wallet 0 PTSI, debt 65.8581907 | 9803 | [`1600417d7feec6d63fa6cbfce842dd27d8adff5359a2644e9fb4f3a3919b887b`](https://stellar.expert/explorer/testnet/tx/1600417d7feec6d63fa6cbfce842dd27d8adff5359a2644e9fb4f3a3919b887b) |
| 8 | `withdraw(931)` | Wallet 999.4146412 bonds, collateral 69, debt 65.8581907 | 12631 | [`d5e8fc24aaff3bc8ea0154664f6ae9e1ee97b329e68a3b406d57f78b372fcd1f`](https://stellar.expert/explorer/testnet/tx/d5e8fc24aaff3bc8ea0154664f6ae9e1ee97b329e68a3b406d57f78b372fcd1f) |
| 9 | `deposit(potosi-alice, 1)` signed by potosi-bob alone | **Failed on chain**: `InvokeHostFunction(Trapped)`, `Error(Auth, InvalidAction)`. potosi-alice's position unchanged | 13185 | [`bde75b56306eabb3a862acf889e905c514e40eaaa529cbf7734c1fbad8497918`](https://stellar.expert/explorer/testnet/tx/bde75b56306eabb3a862acf889e905c514e40eaaa529cbf7734c1fbad8497918) |

The withdrawal is a safe round amount: the remaining debt needed 67.4427867
bonds, and 69 stayed.

### Rejections

Refused in simulation, so never submitted and without a transaction hash. The
CLI reported each as `HostError: Error(Contract, #N)`.

| Call | Error |
|---|---|
| `mint` one unit above the limit (1.5206260 PTSI were left) | 4 `AboveLimit` |
| `repay` one unit more than the debt | 11 `RepayExceedsDebt` |
| `withdraw` one unit more than the collateral | 10 `InsufficientCollateral` |
| `deposit` of zero | 2 `InvalidAmount` |
| potosi-bob: `redeem_from` 1 PTSI while the reserve covers it | 307 `ReserveSufficient` |

The forged deposit (step 9) is the one rejection that reached the chain. It was
built, simulated, signed by `potosi-bob` alone and sent, leaving
`potosi-alice`'s authorization unsigned.

### Totals after the run

`totals`: collateral 690000000, debt 658581907, reserve 315853588, sold
341418093, surplus 0. `total_supply` 1000000000, so supply + surplus = debt +
sold. `health`: `bonds_held` = `bonds_expected` = 1005853588, shortfall 0, not
frozen. These figures change with every new run.

### Fees

The first call that touches a new contract pays the rent that extends its
storage and code to the maximum lifetime: `set_vault` above and the first
`deposit`. A second run, against the same contracts, paid the usual amounts
(the hashes are not listed as claims):

| Call | Fee (stroops) | Transaction |
|---|---:|---|
| `bond.faucet(user, 1100 TBOND)` | 87804 | [`d90ebe7093cb5dcffaa3b10e75158fb67339a83fac336293657eace1e080290f`](https://stellar.expert/explorer/testnet/tx/d90ebe7093cb5dcffaa3b10e75158fb67339a83fac336293657eace1e080290f) |
| `deposit(1000)` | 651228 | [`afb74d098adb826395bba801af008759a1e9b9fb935a4dc94a133fc8b444702f`](https://stellar.expert/explorer/testnet/tx/afb74d098adb826395bba801af008759a1e9b9fb935a4dc94a133fc8b444702f) |
| `mint(500)` | 28376 | [`02058aa10a4fd86bbd1940fa28c5bd9a00dcff67d7b96e96bd82492986557d21`](https://stellar.expert/explorer/testnet/tx/02058aa10a4fd86bbd1940fa28c5bd9a00dcff67d7b96e96bd82492986557d21) |
| `pay(potosi-bob, 100)` | 61570 | [`83f86c8971b03626a19f350e3f0da392443dd5602f25822153a8ce1b7e5d6247`](https://stellar.expert/explorer/testnet/tx/83f86c8971b03626a19f350e3f0da392443dd5602f25822153a8ce1b7e5d6247) |
| `sell(50 bonds)` | 64142 | [`bf5c5166f8412ec3c3444e72cc1af9aed33063a31fe8556a660f80438aea8713`](https://stellar.expert/explorer/testnet/tx/bf5c5166f8412ec3c3444e72cc1af9aed33063a31fe8556a660f80438aea8713) |
| `redeem(20 PTSI)` | 13493 | [`8967e32bdd8bcb29bef104da1f606359046abdc82d0b3c92e662aac20acf505a`](https://stellar.expert/explorer/testnet/tx/8967e32bdd8bcb29bef104da1f606359046abdc82d0b3c92e662aac20acf505a) |
| `repay(534.1418143)` (its whole balance) | 9803 | [`2e1ef4ea8282248259e68777c42093aade34597a1165c6ce5cd60338b6e04a73`](https://stellar.expert/explorer/testnet/tx/2e1ef4ea8282248259e68777c42093aade34597a1165c6ce5cd60338b6e04a73) |
| `withdraw(931)` | 12631 | [`99d0655a17b886c599e9bd9e857a6559547562cc88f7ed8807fb1dbe2d9f3fa3`](https://stellar.expert/explorer/testnet/tx/99d0655a17b886c599e9bd9e857a6559547562cc88f7ed8807fb1dbe2d9f3fa3) |

### Reproduce

`scripts/deploy-vault.sh --fresh` builds the four contracts, deploys a new PTSI
and vault, names the vault and rewrites their entries in
`deployments/testnet.json`. Without `--fresh` it refuses to replace recorded
ones. `pnpm path:testnet` then runs the path with a new account. Running
`scripts/deploy-price.sh` again rewrites the whole deployment file, so the
`bond`, `ptsi` and `vault` entries have to be recorded again.
