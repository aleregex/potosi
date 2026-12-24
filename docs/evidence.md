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

PTSI (`contracts/ptsi`) and the vault (`contracts/vault`) with freeze handling,
the agent permission and the 30-day storage lifetime, wired to the test bond and
price contract above, which were not redeployed. PTSI holds no value.

| | |
|---|---|
| Date | 2026-12-24 (UTC) |
| PTSI contract ID | [`CANZ7X3Z6V6I4EU4YXU4RQBJRHZFHQEB25PZKSSNUXAMSPVLAUKYYAWQ`](https://stellar.expert/explorer/testnet/contract/CANZ7X3Z6V6I4EU4YXU4RQBJRHZFHQEB25PZKSSNUXAMSPVLAUKYYAWQ) |
| PTSI Wasm SHA-256 | `0233fab84dd40c9033bc36044839109a1b8972ae8e64c3336e78f3d7b9b77c72` (14,117 bytes) |
| Vault contract ID | [`CCEFDIJ73CCL2PY7EXKIL2TAGDBKESUFPN7FM3E62CEZR2HICI2LG43X`](https://stellar.expert/explorer/testnet/contract/CCEFDIJ73CCL2PY7EXKIL2TAGDBKESUFPN7FM3E62CEZR2HICI2LG43X) |
| Vault Wasm SHA-256 | `0a13df6a7baa8a9001943f0936b92a8ed825ab257662abba6a0176e81e30eb8c` (41,166 bytes) |
| Admin of both | `potosi-issuer`, `GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA` |

For both contracts, the hash of the built file and the one reported by
`stellar contract info hash` are the same.

**Superseded.** The previous PTSI `CBWTG7L6Z4FBUMIGAI4GFQVVBJP6ZFACN2O72HFPQLSURZNCAIA6ZGPH`
and vault `CDPZA22OSJPFXAS4WTPGEGYVNLR5OOSMEDRCWBSCM7IDMA3A52EGX26D`
do not have `sync_freeze` or the agent functions. They are no longer used.

### Constructor arguments

PTSI: admin `potosi-issuer`. Vault: admin `potosi-issuer`, the test bond, PTSI,
the price contract, and `account_cap` 1000000000000 (100,000 PTSI),
`total_cap` 100000000000000 (10,000,000 PTSI), `sell_fee_bps` 20,
`redeem_fee_bps` 10, `redeem_from_min_ltv_bps` 8000, `close_bonus_bps` 200,
`close_delay_secs` 86400.

### Deployment

| Step | Call | Fee (stroops) | Transaction |
|---|---|---:|---|
| Upload PTSI Wasm | upload | 7715718 | [`2b5688770470ef6ff64c91782deb8ccc87bc268bfd32bf4c79ccf2a22237af2a`](https://stellar.expert/explorer/testnet/tx/2b5688770470ef6ff64c91782deb8ccc87bc268bfd32bf4c79ccf2a22237af2a) |
| Deploy PTSI | `__constructor` | 34629 | [`d0422f378a2e07dcf95782d79bca60e0a8644f7d2c8f5e325063851badaf6b29`](https://stellar.expert/explorer/testnet/tx/d0422f378a2e07dcf95782d79bca60e0a8644f7d2c8f5e325063851badaf6b29) |
| Upload vault Wasm | upload | 25442405 | [`349f665ee99194398003530ce9094b8ad27241e2edbec9746256893993d3d1c6`](https://stellar.expert/explorer/testnet/tx/349f665ee99194398003530ce9094b8ad27241e2edbec9746256893993d3d1c6) |
| Deploy the vault | `__constructor` | 110479 | [`99f42ea930bc2c2015bdf0a179367c1c27389e923048a0efa6a04aa6dfc8473f`](https://stellar.expert/explorer/testnet/tx/99f42ea930bc2c2015bdf0a179367c1c27389e923048a0efa6a04aa6dfc8473f) |
| Name the vault in PTSI | `set_vault` | 25337320 | [`80d0018d3a8226bc062bacc44e0a188b7a42cb438aeb26fd351cecd91052be2b`](https://stellar.expert/explorer/testnet/tx/80d0018d3a8226bc062bacc44e0a188b7a42cb438aeb26fd351cecd91052be2b) |

### First deposit

The first `deposit` after this deployment cost **83831412 stroops (8.38 XLM)**,
against 458066967 (45.8 XLM) with the previous contracts, which extended storage
to the network's maximum. It was made by a run that stopped at its fourth step
because a CLI call timed out while the machine was going to sleep.

| Call | Fee (stroops) | Transaction |
|---|---:|---|
| `bond.faucet(user, 1100 TBOND)` | 87804 | [`ae35e64388b199eff5e0c23d88d71bced7a17c25363d52a4448801cdbc7a0545`](https://stellar.expert/explorer/testnet/tx/ae35e64388b199eff5e0c23d88d71bced7a17c25363d52a4448801cdbc7a0545) |
| `deposit(1000)`, the first | 83831412 | [`e41df2ee689289315646284756f16d97db3f78895c5b0e4e4841cbdc47c4ae12`](https://stellar.expert/explorer/testnet/tx/e41df2ee689289315646284756f16d97db3f78895c5b0e4e4841cbdc47c4ae12) |
| `mint(500)` | 87889 | [`8ad8035beebfab18fbe6b9adeae828c66d4a27deb7235191ed60bedb66fdbd07`](https://stellar.expert/explorer/testnet/tx/8ad8035beebfab18fbe6b9adeae828c66d4a27deb7235191ed60bedb66fdbd07) |

`set_vault` fell from 190403695 to 25337320 stroops. Later deposits cost 159629.

### Scripted path

Two complete runs of `pnpm path:testnet`, each with new accounts. Amounts are in
bonds and PTSI; the calls pass them with 7 decimals. The mint price was
1.0850293 and the limit 9000 bps.

#### User path

Run 1 used `potosi-path-a3d385` (`GAB55D4GIJN4SSPGO6A5VQ3FDPC5O6WCMAXTOL7XII562YA23A44QTZH`).

| # | Step | Fee (stroops) | Run 1 | Run 2 |
|---|---|---:|---|---|
| 1 | faucet 1,100 TBOND | 87804 | [`112816748d78e4d5ed48eaa954bd95200c9a401defb748ca87b90b36daa79178`](https://stellar.expert/explorer/testnet/tx/112816748d78e4d5ed48eaa954bd95200c9a401defb748ca87b90b36daa79178) | [`fac5bc67e8f1f8078040b833fc45b93a2e175e51101fccd5e31ee84fb7bf06a4`](https://stellar.expert/explorer/testnet/tx/fac5bc67e8f1f8078040b833fc45b93a2e175e51101fccd5e31ee84fb7bf06a4) |
| 2 | deposit 1,000 bonds | 159629 | [`8da267a2c03a144b91f9166535bc152b5b38cddd0d59add3e366219758f7706d`](https://stellar.expert/explorer/testnet/tx/8da267a2c03a144b91f9166535bc152b5b38cddd0d59add3e366219758f7706d) | [`77d3fdf8f8713dd2e28f1722e19d32a42e02fb32298b276009467ac1ef1b14f3`](https://stellar.expert/explorer/testnet/tx/77d3fdf8f8713dd2e28f1722e19d32a42e02fb32298b276009467ac1ef1b14f3) |
| 3 | mint 500 PTSI | 28855 | [`de3c6584a01e89cd05c3d3bcb1c56d8eea8af59082de4cead0658ce179a2d611`](https://stellar.expert/explorer/testnet/tx/de3c6584a01e89cd05c3d3bcb1c56d8eea8af59082de4cead0658ce179a2d611) | [`e5d9017c965931a3f39f1c6153b4d0e4e67409189a2719e71b5bd0fa367097d2`](https://stellar.expert/explorer/testnet/tx/e5d9017c965931a3f39f1c6153b4d0e4e67409189a2719e71b5bd0fa367097d2) |
| 4 | pay 100 PTSI to potosi-bob | 62065 / 13495 | [`5e6cc5ff955d1f328bfc68b57ca3e9e1a9a61eb035fe882cc514ffb802c51aef`](https://stellar.expert/explorer/testnet/tx/5e6cc5ff955d1f328bfc68b57ca3e9e1a9a61eb035fe882cc514ffb802c51aef) | [`5a91fc2b00941afa0f1d553ca656737376eaf35cb5c245921e8a2188583a4d7d`](https://stellar.expert/explorer/testnet/tx/5a91fc2b00941afa0f1d553ca656737376eaf35cb5c245921e8a2188583a4d7d) |
| 5 | sell 50 bonds | 64359 | [`3c1fd0642503ba62d8dca665855217d8654dd3c3c884dd4a5a3068b640c4c505`](https://stellar.expert/explorer/testnet/tx/3c1fd0642503ba62d8dca665855217d8654dd3c3c884dd4a5a3068b640c4c505) | [`16a88c601337cf6989025f1f78864c6e219d335181bcb5dc8f8a6622cf40d588`](https://stellar.expert/explorer/testnet/tx/16a88c601337cf6989025f1f78864c6e219d335181bcb5dc8f8a6622cf40d588) |
| 6 | redeem 20 PTSI | 13693 | [`a7c4fcd5d4e8267f267fb5733c91397750dd858005d50b4c5bf9a2f236e9c71a`](https://stellar.expert/explorer/testnet/tx/a7c4fcd5d4e8267f267fb5733c91397750dd858005d50b4c5bf9a2f236e9c71a) | [`76267c2f20d7e8416195488acb59e53861b083e0a70ab3d5bf3b73aa64181533`](https://stellar.expert/explorer/testnet/tx/76267c2f20d7e8416195488acb59e53861b083e0a70ab3d5bf3b73aa64181533) |
| 7 | repay its whole balance | 9856 | [`18e65b86df19452f8663a83fae8f50de537c2ba2e45915227ccdd83e1e15feb2`](https://stellar.expert/explorer/testnet/tx/18e65b86df19452f8663a83fae8f50de537c2ba2e45915227ccdd83e1e15feb2) | [`29b52fb97932eee530d6af4dd26ad20f45f275fa21e80495b4966b244ed82dd9`](https://stellar.expert/explorer/testnet/tx/29b52fb97932eee530d6af4dd26ad20f45f275fa21e80495b4966b244ed82dd9) |
| 8 | withdraw 931 bonds | 12839 | [`ce1d536cfcd325ce761948803fe955f5621407d7070fbf63cc9e646811598b5d`](https://stellar.expert/explorer/testnet/tx/ce1d536cfcd325ce761948803fe955f5621407d7070fbf63cc9e646811598b5d) | [`7d92004ef17ed6a9f89aa04209226397d4f8a3c5562c2d1527447f1c13080ff1`](https://stellar.expert/explorer/testnet/tx/7d92004ef17ed6a9f89aa04209226397d4f8a3c5562c2d1527447f1c13080ff1) |
| 9 | **Failed on chain**: deposit for potosi-alice signed by potosi-bob | 13251 | [`8cabca732ab9bfc0c71e85b93b121696d3e02965cdccc6c9327d92b52357b1b7`](https://stellar.expert/explorer/testnet/tx/8cabca732ab9bfc0c71e85b93b121696d3e02965cdccc6c9327d92b52357b1b7) | [`998e4f895e9a1d8f88141228e7e2e799b39a34846b972c4ce7884d3ec46eca75`](https://stellar.expert/explorer/testnet/tx/998e4f895e9a1d8f88141228e7e2e799b39a34846b972c4ce7884d3ec46eca75) |

The last step is a `deposit` for `potosi-alice` signed by `potosi-bob` alone.
Figures differ a little between runs; these are run 1: 54.1430718 PTSI for 50
bonds sold, 18.4142118 bonds for 20 PTSI redeemed, and a `withdraw` of 931 bonds
that left 69 against a debt of 65.8569282.

Rejected in simulation, so never submitted:

| Call | Error |
|---|---|
| `mint` one unit above the limit | 4 `AboveLimit` |
| `repay` one unit more than the debt | 11 `RepayExceedsDebt` |
| `withdraw` one unit more than the collateral | 10 `InsufficientCollateral` |
| `deposit` of zero | 2 `InvalidAmount` |
| `redeem_from` 1 PTSI while the reserve covers it | 307 `ReserveSufficient` |

After it, in run 1: `totals` {"collateral":"10690000000","debt":"6658569282","reserve":"315857882","sold":"341430718","surplus":"0"}, `health` {"bonds_expected":"11005857882","bonds_held":"11005857882","frozen":false,"shortfall":"0"}.

#### Agent and freeze

Run 1 used `potosi-agent-user-d3e40f` (`GD6QZN5DHSQUS26VD4YWWHWCLCEGH4254S5M5ZHDTXUTENARRA6MYO4A`) with the agent `potosi-agent-2b5f9c` (`GCIBJLTGKZDZG5HBONTKR6FOGXUP2ATF7KI2ZLNQ7AGCFWO7QETPMYJP`); then
`potosi-frozen-34b1f6` (`GBXYTRYJX22NDCZBCP2WQ6N5WVVEU3C6ORYA46PU3E2WXAJQZGDU3RW3`), `potosi-healthy-1d7930` (`GBTGCTAVAEBWNCX4LTQYD4GIZGDDMXJJOFYIFU4T76OSDZU3LPTTTUZ7`) and `potosi-stranger-e2a325` (`GDALIUY7WH57FVLLDPP33KMK4F62ZSQVUIQXST4QW27FHG333UICXPQK`).

| # | Step | Fee (stroops) | Run 1 | Run 2 |
|---|---|---:|---|---|
| 10 | user: faucet 300 TBOND | 87804 | [`3a5c5a856b4988b49c2104f0d14f55d1a84d4d2f3745a7d1ac99a0c4f50ebe84`](https://stellar.expert/explorer/testnet/tx/3a5c5a856b4988b49c2104f0d14f55d1a84d4d2f3745a7d1ac99a0c4f50ebe84) | [`23b75fa8c3dd877d56564fd15220fd7e94edbb8c7ccf87b4c0cb327495a37ae8`](https://stellar.expert/explorer/testnet/tx/23b75fa8c3dd877d56564fd15220fd7e94edbb8c7ccf87b4c0cb327495a37ae8) |
| 11 | user: deposit 200 bonds | 159629 | [`10aa6b4cdd55c7172d88f728c83b8703f397916f3137d2431854f39830b93a17`](https://stellar.expert/explorer/testnet/tx/10aa6b4cdd55c7172d88f728c83b8703f397916f3137d2431854f39830b93a17) | [`8018344ed2d19c21850fcd38d3a22e3adb84c1ee4daa1995a48e17f35433164f`](https://stellar.expert/explorer/testnet/tx/8018344ed2d19c21850fcd38d3a22e3adb84c1ee4daa1995a48e17f35433164f) |
| 12 | user: mint 150 PTSI | 28854 | [`112f60b85e0fd0286a1cc73143aceb34e7132228a83d815dfb34e57f47cb4b54`](https://stellar.expert/explorer/testnet/tx/112f60b85e0fd0286a1cc73143aceb34e7132228a83d815dfb34e57f47cb4b54) | [`01de1d5fbf65df76b1fa83dca4ae9807d220eb31eb144962f46c4eaa458eb85e`](https://stellar.expert/explorer/testnet/tx/01de1d5fbf65df76b1fa83dca4ae9807d220eb31eb144962f46c4eaa458eb85e) |
| 13 | user: set_agent, 100 per operation, 150 per day, one hour | 219772 | [`bc55bca1c3485bdc8d418d692bf9ba66a9084720fd350f81e0aded90adabbd03`](https://stellar.expert/explorer/testnet/tx/bc55bca1c3485bdc8d418d692bf9ba66a9084720fd350f81e0aded90adabbd03) | [`293be6c7bf692e98e6292abe39b6a9a3c5cf0ecdd02af39b4a18079e751b4a40`](https://stellar.expert/explorer/testnet/tx/293be6c7bf692e98e6292abe39b6a9a3c5cf0ecdd02af39b4a18079e751b4a40) |
| 14 | user: allow the vault 200 TBOND at the bond | 8004 | [`80de4c937fbfbad2abba26ce7a8ab3d6c2e8f2f2eaf0db7de27a39aeecb524a5`](https://stellar.expert/explorer/testnet/tx/80de4c937fbfbad2abba26ce7a8ab3d6c2e8f2f2eaf0db7de27a39aeecb524a5) | [`e71fea6f798bb08d78a60d3a6be614af70f99a7832347acea77fd6dea76f8eee`](https://stellar.expert/explorer/testnet/tx/e71fea6f798bb08d78a60d3a6be614af70f99a7832347acea77fd6dea76f8eee) |
| 15 | agent: agent_topup 100 bonds | 14846 | [`377d938607d5cc0663814c92073cbc01d29a6374ac9f457b5e9bb7e1986b123e`](https://stellar.expert/explorer/testnet/tx/377d938607d5cc0663814c92073cbc01d29a6374ac9f457b5e9bb7e1986b123e) | [`25d3fdda8dcc9106fb134e1ffa2915a919417c6c727f56bfe32b17c48d266eef`](https://stellar.expert/explorer/testnet/tx/25d3fdda8dcc9106fb134e1ffa2915a919417c6c727f56bfe32b17c48d266eef) |
| 16 | agent: agent_repay 100 PTSI | 60537 | [`a2aa43fcb60f9f15134afea88d1f948c4e12e7532534668207bcfde22b01a5b7`](https://stellar.expert/explorer/testnet/tx/a2aa43fcb60f9f15134afea88d1f948c4e12e7532534668207bcfde22b01a5b7) | [`6d67629240dca9b996fa9f8fca887f499c639dc9336ac838a4e92927582a7a52`](https://stellar.expert/explorer/testnet/tx/6d67629240dca9b996fa9f8fca887f499c639dc9336ac838a4e92927582a7a52) |
| 17 | **Failed on chain**: the agent calls mint for the user | 14957 | [`44f313671d5e061f7d87a22ea23307025fc4a1c1e1b093963e1435ade4e9c290`](https://stellar.expert/explorer/testnet/tx/44f313671d5e061f7d87a22ea23307025fc4a1c1e1b093963e1435ade4e9c290) | [`75de1d64cf29933ca3df65a8cff6a82d6759a7a73732295e104a6d71b3820237`](https://stellar.expert/explorer/testnet/tx/75de1d64cf29933ca3df65a8cff6a82d6759a7a73732295e104a6d71b3820237) |
| 18 | **Failed on chain**: the agent calls withdraw for the user | 14613 | [`ea4fbc2a4b20eaee354d163994f0eab40a2df31eb7c52d0b78842c4d218c7cab`](https://stellar.expert/explorer/testnet/tx/ea4fbc2a4b20eaee354d163994f0eab40a2df31eb7c52d0b78842c4d218c7cab) | [`43d8df29d1e89604ee6d33793fad48d52f84733a667a2c096f8bf579b3002064`](https://stellar.expert/explorer/testnet/tx/43d8df29d1e89604ee6d33793fad48d52f84733a667a2c096f8bf579b3002064) |
| 19 | user: revoke_agent | 3932 | [`1d232eabb2d3082b1670fd11efbd2c2511ec671ca5c1ad588b65eb6f7cc9bc84`](https://stellar.expert/explorer/testnet/tx/1d232eabb2d3082b1670fd11efbd2c2511ec671ca5c1ad588b65eb6f7cc9bc84) | [`fb9e70adaa0716f6e830f0f5d522ae032963c6640cc366b2bf3d0a56314fa9e4`](https://stellar.expert/explorer/testnet/tx/fb9e70adaa0716f6e830f0f5d522ae032963c6640cc366b2bf3d0a56314fa9e4) |
| 20 | frozen: faucet 500 TBOND | 87804 | [`98ea0492d89b52ed7e4944d88f1731c8e8f82f14bee26d986c3783d0444375c1`](https://stellar.expert/explorer/testnet/tx/98ea0492d89b52ed7e4944d88f1731c8e8f82f14bee26d986c3783d0444375c1) | [`a2c0965f20d23e85c969445f89d5d7a3a6b53367990576ef60bbee20ac197997`](https://stellar.expert/explorer/testnet/tx/a2c0965f20d23e85c969445f89d5d7a3a6b53367990576ef60bbee20ac197997) |
| 21 | frozen: deposit 400 bonds | 159629 | [`f2b3a41ccb8d0f846eef2082b26059dd0b5e7ee802240b27918cb652d144e753`](https://stellar.expert/explorer/testnet/tx/f2b3a41ccb8d0f846eef2082b26059dd0b5e7ee802240b27918cb652d144e753) | [`01fd6d0e6031229e1c73dae4ec1516576d3116f0a61b39366813a5b27c8fe95a`](https://stellar.expert/explorer/testnet/tx/01fd6d0e6031229e1c73dae4ec1516576d3116f0a61b39366813a5b27c8fe95a) |
| 22 | frozen: mint 100 PTSI | 28855 | [`622a180dee154fe5672523cbfbebf0c49e7c3a642da597de3dfda4a0337137c2`](https://stellar.expert/explorer/testnet/tx/622a180dee154fe5672523cbfbebf0c49e7c3a642da597de3dfda4a0337137c2) | [`4ad6c00d6e59a8e2307c62dd4c3d73257486ef6393a38c5acde63b29818466e3`](https://stellar.expert/explorer/testnet/tx/4ad6c00d6e59a8e2307c62dd4c3d73257486ef6393a38c5acde63b29818466e3) |
| 23 | healthy: faucet 300 TBOND | 87804 | [`1fff4404591611038e42902438f3468622ca0bbf1b1f913927f1a61b087b3d1a`](https://stellar.expert/explorer/testnet/tx/1fff4404591611038e42902438f3468622ca0bbf1b1f913927f1a61b087b3d1a) | [`ee1b0ca80837c6dee6f724c5df73952430dc04bd4d356c20376150da7b6918db`](https://stellar.expert/explorer/testnet/tx/ee1b0ca80837c6dee6f724c5df73952430dc04bd4d356c20376150da7b6918db) |
| 24 | healthy: deposit 200 bonds | 159629 | [`591655fbfa105a68506a7f8173096dd1cea2b80b69e764ed4cd4dff9f899dd0b`](https://stellar.expert/explorer/testnet/tx/591655fbfa105a68506a7f8173096dd1cea2b80b69e764ed4cd4dff9f899dd0b) | [`952b5d4fed77b43de8a756613a82facdf7a5e9ae9e696d17993a90b6b110c249`](https://stellar.expert/explorer/testnet/tx/952b5d4fed77b43de8a756613a82facdf7a5e9ae9e696d17993a90b6b110c249) |
| 25 | healthy: mint 50 PTSI | 28854 | [`20d216a90856dfacec469fe80f00b3b8f6f102745a8513a6691a40132b562c50`](https://stellar.expert/explorer/testnet/tx/20d216a90856dfacec469fe80f00b3b8f6f102745a8513a6691a40132b562c50) | [`b7164cf4325e2d9d816ada0662ad2337cd953d45d7ca59fe78395a3f13ed667e`](https://stellar.expert/explorer/testnet/tx/b7164cf4325e2d9d816ada0662ad2337cd953d45d7ca59fe78395a3f13ed667e) |
| 26 | issuer: freeze the user | 61752 | [`6bddcea55cde294591310ed558f4d67240b41e94c8d85a3b35a66cbc9cee96f5`](https://stellar.expert/explorer/testnet/tx/6bddcea55cde294591310ed558f4d67240b41e94c8d85a3b35a66cbc9cee96f5) | [`58c506e510331b91fec44f11a4e4ebda755c835bece9e7c3d3db97b5a1018352`](https://stellar.expert/explorer/testnet/tx/58c506e510331b91fec44f11a4e4ebda755c835bece9e7c3d3db97b5a1018352) |
| 27 | stranger: sync_freeze the frozen user | 6836 | [`86b4c9cc6dc03baf5a16d3216fa1bd7796a5ab4297dd4e8a76ef3064ff7201d4`](https://stellar.expert/explorer/testnet/tx/86b4c9cc6dc03baf5a16d3216fa1bd7796a5ab4297dd4e8a76ef3064ff7201d4) | [`254a28497213c70a9717963968f83e1a46f25bb09c48426e9a585918246cd9d6`](https://stellar.expert/explorer/testnet/tx/254a28497213c70a9717963968f83e1a46f25bb09c48426e9a585918246cd9d6) |
| 28 | frozen: repay 10 PTSI | 58407 | [`9ccfe0850bed77dd2d7826f320d235a4ded605d6aeda9e0ab4b031c4d8da2991`](https://stellar.expert/explorer/testnet/tx/9ccfe0850bed77dd2d7826f320d235a4ded605d6aeda9e0ab4b031c4d8da2991) | [`7598670967e125acd3048f22e8eb0722f11c4a3823d390ecba2f55c369c34311`](https://stellar.expert/explorer/testnet/tx/7598670967e125acd3048f22e8eb0722f11c4a3823d390ecba2f55c369c34311) |
| 29 | issuer: clawback 50 bonds from the vault | 3963 | [`aa1704d7ad107498ea0b3c09398fdf63a2c48a360eb41b3566f9e3638d029d5d`](https://stellar.expert/explorer/testnet/tx/aa1704d7ad107498ea0b3c09398fdf63a2c48a360eb41b3566f9e3638d029d5d) | [`c9084e8aa8a312b85a4ead5579b810757b395b85fa474403933e3db73b27d25c`](https://stellar.expert/explorer/testnet/tx/c9084e8aa8a312b85a4ead5579b810757b395b85fa474403933e3db73b27d25c) |
| 30 | stranger: sync_freeze books the loss | 68304 | [`816196f9f17345419e0600baca8a62d40909ba03a3c28e0f601546a2815ccf0e`](https://stellar.expert/explorer/testnet/tx/816196f9f17345419e0600baca8a62d40909ba03a3c28e0f601546a2815ccf0e) | [`38eb11bc65add27d927791f8360bdcd6b096d720bb2d24b2e60169303ca202b2`](https://stellar.expert/explorer/testnet/tx/38eb11bc65add27d927791f8360bdcd6b096d720bb2d24b2e60169303ca202b2) |
| 31 | healthy: withdraw 10 bonds | 12839 | [`6834f9e91106eb5414a153441b6df8e2b3b9be1424b18118aea2c41cd5f223df`](https://stellar.expert/explorer/testnet/tx/6834f9e91106eb5414a153441b6df8e2b3b9be1424b18118aea2c41cd5f223df) | [`967c72af46c0c52a6d21a186f3526407360e38738bb45f1749e3985cf4e91a74`](https://stellar.expert/explorer/testnet/tx/967c72af46c0c52a6d21a186f3526407360e38738bb45f1749e3985cf4e91a74) |
| 32 | issuer: unfreeze the user | 3747 | [`385cf6d2435d47fbc20d1c6210c0c21bdee67ba2b590c67189aabf79b3efc759`](https://stellar.expert/explorer/testnet/tx/385cf6d2435d47fbc20d1c6210c0c21bdee67ba2b590c67189aabf79b3efc759) | [`c725b65eca408af67e241127d256651e7a02af332193a856f08c018bd9086a4a`](https://stellar.expert/explorer/testnet/tx/c725b65eca408af67e241127d256651e7a02af332193a856f08c018bd9086a4a) |
| 33 | admin: release_position | 7843 | [`9e4b71c43bfdfd5eb2a59ae779d7351171e4939d08b9d89eeb829270dbbaf7e8`](https://stellar.expert/explorer/testnet/tx/9e4b71c43bfdfd5eb2a59ae779d7351171e4939d08b9d89eeb829270dbbaf7e8) | [`c5b546ca1cb2e289b2bd9b8eae368e281a541ad7622103f0d15a3e0f64cb8bb1`](https://stellar.expert/explorer/testnet/tx/c5b546ca1cb2e289b2bd9b8eae368e281a541ad7622103f0d15a3e0f64cb8bb1) |
| 34 | admin: set_exit_only true | 3838 | [`34a0775ad3251fbc88b4cdddeb09c93cc98a5f985812eed0c0613587b1428c68`](https://stellar.expert/explorer/testnet/tx/34a0775ad3251fbc88b4cdddeb09c93cc98a5f985812eed0c0613587b1428c68) | [`29fea7a83fc4416a081cdd6044c99477033eeb5b55c384a6bd90ec710fa21863`](https://stellar.expert/explorer/testnet/tx/29fea7a83fc4416a081cdd6044c99477033eeb5b55c384a6bd90ec710fa21863) |
| 35 | repay 10 PTSI in exit-only mode | 58408 | [`fac8a94513bbb947675e9637fcd9bbbe4ccc44337f72ee973647f416f8f181a0`](https://stellar.expert/explorer/testnet/tx/fac8a94513bbb947675e9637fcd9bbbe4ccc44337f72ee973647f416f8f181a0) | [`48fd09220a5c0e20fac78b4e767b9da74dabc526711ad12a70117b1872a011be`](https://stellar.expert/explorer/testnet/tx/48fd09220a5c0e20fac78b4e767b9da74dabc526711ad12a70117b1872a011be) |
| 36 | admin: set_exit_only false | 3838 | [`2cdf66682b6e2276fe7ff110609bf55101b38306140ee60672b9d62ed7974b5f`](https://stellar.expert/explorer/testnet/tx/2cdf66682b6e2276fe7ff110609bf55101b38306140ee60672b9d62ed7974b5f) | [`35ba15526ef05bee681071c9ea10d203f3980b4ffb6025fff630bfbac82b5adc`](https://stellar.expert/explorer/testnet/tx/35ba15526ef05bee681071c9ea10d203f3980b4ffb6025fff630bfbac82b5adc) |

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
- `sync_freeze` carries no authorization. It cost 6836 stroops when it only
  stored the freeze and 68304 when it booked the loss.
- `set_agent` cost 219772 stroops, `agent_topup` 14846 and `agent_repay` 60537.

### Reproduce

`scripts/deploy-vault.sh --fresh` builds the four contracts, deploys a new PTSI
and vault, names the vault and rewrites their entries in
`deployments/testnet.json`. Without `--fresh` it refuses to replace recorded
ones. `pnpm path:testnet` then runs both sections with new accounts. The second
section needs the identity `potosi-issuer` (bond issuer and vault admin) and is
skipped, saying so, without it. Running `scripts/deploy-price.sh` again rewrites
the whole deployment file, so the `bond`, `ptsi` and `vault` entries have to be
recorded again.
