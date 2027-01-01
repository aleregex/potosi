# On-chain evidence

## Test bond

The test bond (`contracts/bond`) deployed and exercised on Stellar testnet. It
is a stand-in for a real tokenized bond and holds no value.

| | |
|---|---|
| Network | Stellar testnet (`Test SDF Network ; September 2015`) |
| Date | 2026-12-27 (UTC) |
| Contract ID | [`CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI`](https://stellar.expert/explorer/testnet/contract/CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI) |
| Wasm SHA-256 | `d5f1516883b44e6a4989060961d1e1b3fd8852cebc848e0983c35d6dc865e038` |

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
| Upload Wasm | `stellar contract deploy` (upload) | Success | [`1a57543a5d23087aa64a96799c2546f3701baf2ebfa94fc4a453a14f730fb7de`](https://stellar.expert/explorer/testnet/tx/1a57543a5d23087aa64a96799c2546f3701baf2ebfa94fc4a453a14f730fb7de) |
| Deploy | `__constructor` | Success, contract created | [`71d5d71a59c93e5d893a85b9cb4a2a53665d4da2be102559fc1c3a0b51563f94`](https://stellar.expert/explorer/testnet/tx/71d5d71a59c93e5d893a85b9cb4a2a53665d4da2be102559fc1c3a0b51563f94) |
| a | issuer: `mint(alice, 1000 TBOND)` | Success | [`d2c7a66a73805ae139092cb6e0804d742baf0c8fe5c0d1fbdc6134bcea4224a8`](https://stellar.expert/explorer/testnet/tx/d2c7a66a73805ae139092cb6e0804d742baf0c8fe5c0d1fbdc6134bcea4224a8) |
| b | alice: `transfer(alice, bob, 100 TBOND)` | Success | [`9ecdc9d42891d8028f004d8a9305463f7f93dc5b2e97c7aae6e40b0faef91f70`](https://stellar.expert/explorer/testnet/tx/9ecdc9d42891d8028f004d8a9305463f7f93dc5b2e97c7aae6e40b0faef91f70) |
| c | issuer: `freeze(alice)` | Success | [`5b06ad418c7ccc2c798b7608886ab32bd079585c8d76660164a104d926191bde`](https://stellar.expert/explorer/testnet/tx/5b06ad418c7ccc2c798b7608886ab32bd079585c8d76660164a104d926191bde) |
| d | alice: `transfer(alice, bob, 1 TBOND)` while frozen | Rejected: `Error(Contract, #200)` (`AccountFrozen`) | none (failed in simulation) |
| e | issuer: `unfreeze(alice)` | Success | [`ba8ebe173987776fd70c18c09f1e078e2561e85d11ef7f349fc43b4e1f66f745`](https://stellar.expert/explorer/testnet/tx/ba8ebe173987776fd70c18c09f1e078e2561e85d11ef7f349fc43b4e1f66f745) |
| e | alice: `transfer(alice, bob, 1 TBOND)` | Success | [`aad9f2ee93722bcd41365a12769669d2da1a85318545840fc5fa25f332969d2d`](https://stellar.expert/explorer/testnet/tx/aad9f2ee93722bcd41365a12769669d2da1a85318545840fc5fa25f332969d2d) |
| f | issuer: `clawback(bob, 50 TBOND)` | Success | [`7dff330c4c4f6b9d49448388899f56e0620c05bc44fae5b38e63f243ebea6144`](https://stellar.expert/explorer/testnet/tx/7dff330c4c4f6b9d49448388899f56e0620c05bc44fae5b38e63f243ebea6144) |
| g | bob: `faucet(bob, 10 TBOND)` | Success | [`35301e566b23eae9c00059747fca8763227fb9175a309678bceb928c0a0372be`](https://stellar.expert/explorer/testnet/tx/35301e566b23eae9c00059747fca8763227fb9175a309678bceb928c0a0372be) |
| g | bob: `faucet(bob, 10001 TBOND)`, over the cap | Rejected: `Error(Contract, #17)` (`FaucetCapReached`) | none (failed in simulation) |
| h | `balance(alice)` | `9000000000` (900 TBOND: the 899 of these steps and 1 from an earlier faucet call of the [scripted path](#scripted-path)) | none (read only) |
| h | `balance(bob)` | `610000000` (61 TBOND) | none (read only) |
| h | `is_frozen(alice)` | `false` | none (read only) |
| h | `authorized(alice)` | `true`; it was `false` between steps c and e | none (read only) |

### Reproduce

`scripts/deploy-bond.sh` builds the contract, creates and funds any missing test
identity and deploys a fresh instance. The new instance has its own contract ID.
The bond before this one, `CAQ7CXVHO6KDBONQJUDUY7GZ4GKRWU52TUPJRX4RAOHZF7IV4PO6VIAY`, has no
`authorized` and is listed under `superseded` in `deployments/testnet.json`.
Testnet is reset from time to time, after which the links above stop resolving.

## The release of 31 December

What testnet runs now: the contracts of [the release](release.md), [deployed a second time](release.md#the-second-deployment)
with two changes, and wired to the test bond above. The three sections after this one are
about the contracts before it.

| Contract | ID | Wasm SHA-256 | Deployment |
|---|---|---|---|
| Price | [`CBVAOGRWLH4F3FE6AJAB6ZMBV2NZTY7BLFWQHPLFRZXXLTMSQGGSLPOX`](https://stellar.expert/explorer/testnet/contract/CBVAOGRWLH4F3FE6AJAB6ZMBV2NZTY7BLFWQHPLFRZXXLTMSQGGSLPOX) | `9a05454f6da22c7fc356b1759584385ea493f56f5606a56bb9bec584a5b7a0ec` | [`ec97356e29bc3f644d724e55122b3981ccfed05194bdc441e417464bdc735173`](https://stellar.expert/explorer/testnet/tx/ec97356e29bc3f644d724e55122b3981ccfed05194bdc441e417464bdc735173) |
| PTSI | [`CAVP4LEDUAKR6LBU7QCXATNK5S7HAULUI5JNIGLGZP3IRUUYMBB5HDDF`](https://stellar.expert/explorer/testnet/contract/CAVP4LEDUAKR6LBU7QCXATNK5S7HAULUI5JNIGLGZP3IRUUYMBB5HDDF) | `0233fab84dd40c9033bc36044839109a1b8972ae8e64c3336e78f3d7b9b77c72` | [`4d55a8c41e3ffece0539b35296b7379918fe835382b6f556e857b49ec7bbc16c`](https://stellar.expert/explorer/testnet/tx/4d55a8c41e3ffece0539b35296b7379918fe835382b6f556e857b49ec7bbc16c) |
| Vault | [`CCKHGRVGSRCVIDKZ4GKOGLFJCTH32WXMXMUC5HSJVZTQZ7NBYZYLHWC2`](https://stellar.expert/explorer/testnet/contract/CCKHGRVGSRCVIDKZ4GKOGLFJCTH32WXMXMUC5HSJVZTQZ7NBYZYLHWC2) | `57aacd47b99acf2fbd697d75880bcaeb59103e3dd962af85e9fe6b1896af3137` | [`1be2a86f2e0da7e60f820c09eb6d6321e77a30be7701ab9bfddad292a9e6aec3`](https://stellar.expert/explorer/testnet/tx/1be2a86f2e0da7e60f820c09eb6d6321e77a30be7701ab9bfddad292a9e6aec3) |
| Desk that sells test bonds | [`CAOU4HA6Z7ZZJYR6ESW23N44O6Z5RUWVXXQNXKZBKELBH74QCQYFRJ7M`](https://stellar.expert/explorer/testnet/contract/CAOU4HA6Z7ZZJYR6ESW23N44O6Z5RUWVXXQNXKZBKELBH74QCQYFRJ7M) | `a21349cec2a69c5d933c2034b61f8be0ae473db1efea1a5ad2e1a6421832ddae` | [`a58865459090894edabf99c4eeccad6f1d198e8e705c2d75c8b3429cc4324ae6`](https://stellar.expert/explorer/testnet/tx/a58865459090894edabf99c4eeccad6f1d198e8e705c2d75c8b3429cc4324ae6) |

Two calls complete the set: PTSI was told its vault in
[`c1954cbd390f20125adefc3055346ec44ac40f72cf852856237081071de9b762`](https://stellar.expert/explorer/testnet/tx/c1954cbd390f20125adefc3055346ec44ac40f72cf852856237081071de9b762),
and the desk got 100,000 test bonds in
[`04907d1ccce93ec497ffffb03d7ff009ade81b3c608431b7d0d83f5535022c55`](https://stellar.expert/explorer/testnet/tx/04907d1ccce93ec497ffffb03d7ff009ade81b3c608431b7d0d83f5535022c55).

Admin of the four: `potosi-issuer`. That account needs 2 of 3 signatures since 08:07 UTC on 31 December
([`7811d7a913680d64db193bb3d451ef93a2254edaafc8207501caa5c5242a7a7a`](https://stellar.expert/explorer/testnet/tx/7811d7a913680d64db193bb3d451ef93a2254edaafc8207501caa5c5242a7a7a)).
Two transactions that change nothing carry the signatures of its first and second keys
([`9744093e99494b5c408511e7a8df8e88c53c26bd137dce659797505c73d940aa`](https://stellar.expert/explorer/testnet/tx/9744093e99494b5c408511e7a8df8e88c53c26bd137dce659797505c73d940aa))
and of its first and third ([`f0c880885cfc89e529cb01766da2bbe4ddc2c3603d83e21510161d6f88335fe2`](https://stellar.expert/explorer/testnet/tx/f0c880885cfc89e529cb01766da2bbe4ddc2c3603d83e21510161d6f88335fe2)).
Three different people hold one key each, on their own devices, by the owner's word, with neutral labels and no names ([evidence/admin-signers.json](evidence/admin-signers.json), [S-18](security.md#s-18)).
The three stand-in sources, whose admin is
`potosi-sources`, and the desk's test USDC are in [running.md](running.md#what-is-deployed-on-testnet).
`pnpm proof` reads the hashes, the admins, the parameters and the vault's configuration from
the network ([claims.json](claims.json)). The bond with one feed and the end of an old close
clock were rehearsed on contracts of their own
([evidence/one-feed-rehearsal.txt](evidence/one-feed-rehearsal.txt)).

## The release of 30 December

**Replaced on 2026-12-31.** The first deployment of [the release](release.md), wired to the
same test bond. The two sections after this one are about the contracts before it.

| Contract | ID | Wasm SHA-256 | Deployment |
|---|---|---|---|
| Price | [`CDUBSHKISQTNHVLXVHGUIV4WECR4Q62ONZQV2BQ3SUWVF6JM6MYAKB2C`](https://stellar.expert/explorer/testnet/contract/CDUBSHKISQTNHVLXVHGUIV4WECR4Q62ONZQV2BQ3SUWVF6JM6MYAKB2C) | `0f6948f325de9d319929fd7f5c5a3ff1d0bb6e9edfdeef5c1dac17668d5c041e` | [`d3c8fc11ebf2e31f52588cedcdab5efe112d1962ed8e0ebd23ab0b640efd9817`](https://stellar.expert/explorer/testnet/tx/d3c8fc11ebf2e31f52588cedcdab5efe112d1962ed8e0ebd23ab0b640efd9817) |
| PTSI | [`CDBM5FTPZBIB3Y3THBELBFF2RGAWUSJSLVLAV3OP5VCHZNCQJ5OH3ISK`](https://stellar.expert/explorer/testnet/contract/CDBM5FTPZBIB3Y3THBELBFF2RGAWUSJSLVLAV3OP5VCHZNCQJ5OH3ISK) | `0233fab84dd40c9033bc36044839109a1b8972ae8e64c3336e78f3d7b9b77c72` | [`18cd6ef0ee813decdf5732e5ca465086d82d5629b396fbf5631cf1c628b516bb`](https://stellar.expert/explorer/testnet/tx/18cd6ef0ee813decdf5732e5ca465086d82d5629b396fbf5631cf1c628b516bb) |
| Vault | [`CAYS4C5DUV645DKXAOUDFONPSWOSJBABYGLW46PF2LEFRLYFFPILZUKK`](https://stellar.expert/explorer/testnet/contract/CAYS4C5DUV645DKXAOUDFONPSWOSJBABYGLW46PF2LEFRLYFFPILZUKK) | `51669cfd540c094565183826ba20ae3fbf980d77e506a51a68d4a482a19f5703` | [`5f7a3822eac2efb127d0edfdb26a4e56729934b27a1dd3ae10074bed3b109649`](https://stellar.expert/explorer/testnet/tx/5f7a3822eac2efb127d0edfdb26a4e56729934b27a1dd3ae10074bed3b109649) |
| Desk that sells test bonds | [`CDEQZT3GB34U5DN4Y774ZTJ6YDS24DSKJVUIUXCGNBBEN7M2TJACZDND`](https://stellar.expert/explorer/testnet/contract/CDEQZT3GB34U5DN4Y774ZTJ6YDS24DSKJVUIUXCGNBBEN7M2TJACZDND) | `a21349cec2a69c5d933c2034b61f8be0ae473db1efea1a5ad2e1a6421832ddae` | [`46dc5349a08ff233e201e6e1589a67c61ed86aae7c902bf40b238e331872dbf6`](https://stellar.expert/explorer/testnet/tx/46dc5349a08ff233e201e6e1589a67c61ed86aae7c902bf40b238e331872dbf6) |

Admin of the four: `potosi-issuer`. The other addresses of that set are in
[release.md](release.md#the-contracts-before). The loan, the refused attacks and the leaving of a
holder were rehearsed on contracts of their own
([evidence/release-rehearsal.txt](evidence/release-rehearsal.txt)).

## Price

**Replaced on 2026-12-30.** The price contract (`contracts/price`), with the report limits, deployed on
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

Commit `b718d8e` builds this Wasm.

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

On 2026-12-24 a script since removed, signed by `potosi-issuer`,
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
value. `--fresh` replaces recorded contracts. The readings stay usable for 12 hours, so without a new run of the script
`oracle_median` and `mint_price` fail with `Error(Contract, #7)`.

## PTSI and vault

**Replaced on 2026-12-30.** PTSI (`contracts/ptsi`) and the vault (`contracts/vault`) with freeze handling,
the agent permission, the 30-day storage lifetime, `settle` and a close line at 92%
of the bonds' value, wired to the test bond above, deployed the same day, and to
the price contract above. The vault asks the bond `authorized`, which a Stellar
asset also answers ([security.md](security.md#whose-freeze-counts)). PTSI holds no value.

| | |
|---|---|
| Date | 2026-12-27 (UTC) |
| PTSI contract ID | [`CC2PIQ2JL2KIJKLRG2BLWBA66IPSN5OPEDDP4UYWYUDZ6LM6Q53TIHKN`](https://stellar.expert/explorer/testnet/contract/CC2PIQ2JL2KIJKLRG2BLWBA66IPSN5OPEDDP4UYWYUDZ6LM6Q53TIHKN) |
| PTSI Wasm SHA-256 | `0233fab84dd40c9033bc36044839109a1b8972ae8e64c3336e78f3d7b9b77c72` (14,117 bytes) |
| Vault contract ID | [`CAHKIPKKND3FAHTXVU7YII23ASGWAK5TXG53B35UO4ZMEJT3N2GZFMIT`](https://stellar.expert/explorer/testnet/contract/CAHKIPKKND3FAHTXVU7YII23ASGWAK5TXG53B35UO4ZMEJT3N2GZFMIT) |
| Vault Wasm SHA-256 | `cc50db74dc8329f7230f477a78e001539ba19f3bb39b8cd6a887d73666bc47b6` (44,094 bytes) |
| Admin of both | `potosi-issuer`, `GCHRG75FPZY4U7SJABNFAY5G2GHD3ECH7MIN7BZJXKLNPMR3BOES7GZA` |

For both contracts, the hash of the built file and the one reported by
`stellar contract info hash` are the same.

**Superseded.** No longer used, and also listed under `superseded` in
`deployments/testnet.json`:

- PTSI `CD2OXLLM3S7WL6Y65XDIVFRNW4TNKYFCQIQFV7AEIRQUSGCV4JPVZEKX` and vault
  `CDNL7T5L3H7SNPK4GFJ2RWDURP3UH3LKNMPL3R2P6BELQ52EHMJG655S`, with the test bond
  `CAQ7CXVHO6KDBONQJUDUY7GZ4GKRWU52TUPJRX4RAOHZF7IV4PO6VIAY`: the vault asks
  `is_frozen`, which no Stellar asset has. What was in them stays there.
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
| Deploy PTSI | `__constructor` | 34629 | [`3a8256125541579f4c76cad1695efcaa48150b3951429a8e8098bbc19751f0f2`](https://stellar.expert/explorer/testnet/tx/3a8256125541579f4c76cad1695efcaa48150b3951429a8e8098bbc19751f0f2) |
| Upload vault Wasm | upload | 27082064 | [`0354c35198003a0fab698caf29182698fbc1a5f3dbb73e626ddaa97a181833cf`](https://stellar.expert/explorer/testnet/tx/0354c35198003a0fab698caf29182698fbc1a5f3dbb73e626ddaa97a181833cf) |
| Deploy the vault | `__constructor` | 113749 | [`c067f9542af88409878e53d65a9010e014727f5015a4eb15a3deda5d8d9f5bdd`](https://stellar.expert/explorer/testnet/tx/c067f9542af88409878e53d65a9010e014727f5015a4eb15a3deda5d8d9f5bdd) |
| Name the vault in PTSI | `set_vault` | 130501 | [`7ac3db4094dd71260cb1714287c22dac63ca5be01bfa80783c0407400433355d`](https://stellar.expert/explorer/testnet/tx/7ac3db4094dd71260cb1714287c22dac63ca5be01bfa80783c0407400433355d) |

The PTSI Wasm did not change, so it was not uploaded again. It was uploaded by
[`2b5688770470ef6ff64c91782deb8ccc87bc268bfd32bf4c79ccf2a22237af2a`](https://stellar.expert/explorer/testnet/tx/2b5688770470ef6ff64c91782deb8ccc87bc268bfd32bf4c79ccf2a22237af2a).

### First deposit

The first `deposit` after this deployment cost **89082985 stroops (8.91 XLM)**.
It was the market maker's, while moving the [swap market](markets.md) to this
PTSI. With the first contracts, which extended storage to the network's maximum,
it cost 458066967 (45.8 XLM).

| Call | Fee (stroops) | Transaction |
|---|---:|---|
| `deposit(564)`, the first | 89082985 | [`92a475fa5ebfe7c3cd7d58c20402c1240f4f8e1beb9a4ba25008babae8c79eb4`](https://stellar.expert/explorer/testnet/tx/92a475fa5ebfe7c3cd7d58c20402c1240f4f8e1beb9a4ba25008babae8c79eb4) |
| `mint(500)` | 87952 | [`b70381f15284ecb6416a4163e0d9bdd272c2686b5e4d7a48322bd70b5993551c`](https://stellar.expert/explorer/testnet/tx/b70381f15284ecb6416a4163e0d9bdd272c2686b5e4d7a48322bd70b5993551c) |

Later deposits cost 159649.

### Scripted path

One complete run of `pnpm path:testnet`, with new accounts. Amounts are in
bonds and PTSI; the calls pass them with 7 decimals. The mint price was
1.0848960 and the limit 9000 bps.

#### User path

The run used `potosi-path-960954` (`GCHYNFL2KCWVMGD5MGRKID3O2QK6FVJXDHNQW3I3K6MI7MSYULN2JQPY`).

| # | Step | Fee (stroops) | Transaction |
|---|---|---:|---|
| 1 | faucet 1,100 TBOND | 87805 | [`7da9ee6941dfa8d8eadc671a27ebbc44d4921ce9bc85ec432b24ba5e0c40a602`](https://stellar.expert/explorer/testnet/tx/7da9ee6941dfa8d8eadc671a27ebbc44d4921ce9bc85ec432b24ba5e0c40a602) |
| 2 | deposit 1,000 bonds | 159649 | [`97a52e629ded0b10737e8b8b99a8d1a60a7c9539d61edff52939d12c37b758e2`](https://stellar.expert/explorer/testnet/tx/97a52e629ded0b10737e8b8b99a8d1a60a7c9539d61edff52939d12c37b758e2) |
| 3 | mint 500 PTSI | 28917 | [`7f42a95008e124a91bd8bfd4dde4077c233b7e6576638737822b0740e076b190`](https://stellar.expert/explorer/testnet/tx/7f42a95008e124a91bd8bfd4dde4077c233b7e6576638737822b0740e076b190) |
| 4 | pay 100 PTSI to potosi-bob | 29208 | [`aeb976e63c0ac53d571b13b5e8989ca0849d8e1ff67454e21cebf8fad7faa8a9`](https://stellar.expert/explorer/testnet/tx/aeb976e63c0ac53d571b13b5e8989ca0849d8e1ff67454e21cebf8fad7faa8a9) |
| 5 | sell 50 bonds | 64424 | [`e359bc48297f4ba8e049c5958ca0e3758790cf14cdbac01ce441c01e0e017715`](https://stellar.expert/explorer/testnet/tx/e359bc48297f4ba8e049c5958ca0e3758790cf14cdbac01ce441c01e0e017715) |
| 6 | redeem 20 PTSI | 13735 | [`2c22e06475dc2a7e55e70d96c8883bbe90718e6c2304d9313f4d70eaefb05304`](https://stellar.expert/explorer/testnet/tx/2c22e06475dc2a7e55e70d96c8883bbe90718e6c2304d9313f4d70eaefb05304) |
| 7 | repay its whole balance | 9872 | [`5f2acacd6d548a9e0bf2e2896e95ecaa0a6785ce4b133998ae5ba843cebdfbae`](https://stellar.expert/explorer/testnet/tx/5f2acacd6d548a9e0bf2e2896e95ecaa0a6785ce4b133998ae5ba843cebdfbae) |
| 8 | withdraw 931 bonds | 12901 | [`a52741bdb2f3393e18a107e3cf3ca599e4141303d610de4f4b1ae9d66ed99a7f`](https://stellar.expert/explorer/testnet/tx/a52741bdb2f3393e18a107e3cf3ca599e4141303d610de4f4b1ae9d66ed99a7f) |
| 9 | **Failed on chain**: deposit for potosi-alice signed by potosi-bob | 13274 | [`c71c4217c39682ff7f0892058448af52899098e4359c6f526e1e3add76213ff7`](https://stellar.expert/explorer/testnet/tx/c71c4217c39682ff7f0892058448af52899098e4359c6f526e1e3add76213ff7) |

The last step is a `deposit` for `potosi-alice` signed by `potosi-bob` alone.
In that run: 54.1371786 PTSI for 50 bonds sold, 18.4162163 bonds for 20 PTSI
redeemed, and a `withdraw` of 931 bonds that left 69 against a debt of
65.8628214.

Rejected in simulation, so never submitted:

| Call | Error |
|---|---|
| `mint` one unit above the limit | 4 `AboveLimit` |
| `repay` one unit more than the debt | 11 `RepayExceedsDebt` |
| `withdraw` one unit more than the collateral | 10 `InsufficientCollateral` |
| `deposit` of zero | 2 `InvalidAmount` |
| `redeem_from` 1 PTSI while the reserve covers it | 307 `ReserveSufficient` |

After it: `totals` {"collateral":"8580000000","debt":"7658628214","reserve":"315837837","sold":"341371786","surplus":"0"}, `health` {"bonds_expected":"8895837837","bonds_held":"8895837837","frozen":false,"shortfall":"0"}.

#### Close line

The script reads `config()` and stops unless `close_ltv_bps` is 9200. A new
account, here `potosi-close-user-282db0` (`GCJGWW3GPBEUUFWVREYQKFBDXFPRH4LOQJZJU5AB4YKCDD3SMIWQ4ZTI`), then borrows the most the limit allows,
97.6406400 PTSI against 100 bonds, and `potosi-bob` calls `close` on it.

| # | Step | Fee (stroops) | Transaction |
|---|---|---:|---|
| 10 | user: faucet 200 TBOND | 87805 | [`6ca2126cbbe296d7f6c5b5852b94a4f5fa6c80999c5918cc41aa31409f964d13`](https://stellar.expert/explorer/testnet/tx/6ca2126cbbe296d7f6c5b5852b94a4f5fa6c80999c5918cc41aa31409f964d13) |
| 11 | user: deposit 100 bonds | 159649 | [`b9a4e49780b37d3841ddcb50294b6570b1999e97a0400dee11b2f34df3f2bfd8`](https://stellar.expert/explorer/testnet/tx/b9a4e49780b37d3841ddcb50294b6570b1999e97a0400dee11b2f34df3f2bfd8) |
| 12 | user: mint the most the limit allows | 28916 | [`5b045e8d48bb54f9510234a9f0f26d6d2b4458660d146f52bb9c863d69ca7cb7`](https://stellar.expert/explorer/testnet/tx/5b045e8d48bb54f9510234a9f0f26d6d2b4458660d146f52bb9c863d69ca7cb7) |
| 13 | potosi-bob: `close` the healthy position | 6071 | [`91d5f18ae2cd019c3a17f33fcd6feb58fcec60d410e7fedc9763283a8392b150`](https://stellar.expert/explorer/testnet/tx/91d5f18ae2cd019c3a17f33fcd6feb58fcec60d410e7fedc9763283a8392b150) |
| 14 | user: repay everything | 58708 | [`07b9f69066c592de5bd7a0ba90d27ab59f2511225a0cbace1285be09d51b600e`](https://stellar.expert/explorer/testnet/tx/07b9f69066c592de5bd7a0ba90d27ab59f2511225a0cbace1285be09d51b600e) |
| 15 | user: withdraw everything | 11145 | [`292361f0cb3d9ee3892d469ed96b851cf13a13deed436cb7d453b0dc8c41615d`](https://stellar.expert/explorer/testnet/tx/292361f0cb3d9ee3892d469ed96b851cf13a13deed436cb7d453b0dc8c41615d) |

After the `close`, `over_limit_since` was empty, the debt and the collateral were
unchanged: the position was at the borrowing limit, under the close line, so no
clock started. A position over the line was not produced on these contracts; it was on
separate ones ([security demo](#security-demo)).

#### Agent and freeze

The run used `potosi-agent-user-48e09d` (`GCJ3LUTMYZI2VOZEG5ZPNURMHTS54OZTH7IHBMVQYK5VBVP3JLPGEASP`) with the agent `potosi-agent-bbcb71` (`GCXDYU6S275QQXF67UTN4HBQSQKEANFXXOWZ7S6EEWWU3VFRCDYHIQRP`); then
`potosi-frozen-e6ca46` (`GAEOH5MDVJZ3Q63SDEYL2R6OH77KKVOEKP2SIZ7GFYMAZVUWLH2643A2`), `potosi-healthy-c139c9` (`GCWESJI6KRFV6W5VHPKRYRJ3JHILLZ5EZ66V6G7PKHEA46AZERT43KO4`) and `potosi-stranger-e2a039` (`GA5BCGTARSB3CC6CV25IU537ZOJ7TT2ZNA7VS23FMQ3TPGLGOL5FQARJ`).

| # | Step | Fee (stroops) | Transaction |
|---|---|---:|---|
| 16 | user: faucet 300 TBOND | 87805 | [`b8b2396def5d1526f1559d9e3aab17b8e6d015f58acca6bb7c4450037bd8b8e6`](https://stellar.expert/explorer/testnet/tx/b8b2396def5d1526f1559d9e3aab17b8e6d015f58acca6bb7c4450037bd8b8e6) |
| 17 | user: deposit 200 bonds | 159649 | [`8aac77fb292a4806a78063ecd3fd257310e528dc003aa3726140a1c8baf65d2f`](https://stellar.expert/explorer/testnet/tx/8aac77fb292a4806a78063ecd3fd257310e528dc003aa3726140a1c8baf65d2f) |
| 18 | user: mint 150 PTSI | 28916 | [`8ba45289cfc7a1b090a4d7f92dfc17562a68e3fa0c16773e6724814fb0517c7b`](https://stellar.expert/explorer/testnet/tx/8ba45289cfc7a1b090a4d7f92dfc17562a68e3fa0c16773e6724814fb0517c7b) |
| 19 | user: set_agent, 100 per operation, 150 per day, one hour | 219773 | [`07c0a397540d50cb536ef665aafe008232ede9337148633e36c84e9d7ade2ec0`](https://stellar.expert/explorer/testnet/tx/07c0a397540d50cb536ef665aafe008232ede9337148633e36c84e9d7ade2ec0) |
| 20 | user: allow the vault 200 TBOND at the bond | 8005 | [`d58c49712a88d2682abfa0885f69531d7b619b4917458934ccdd737a45505e8a`](https://stellar.expert/explorer/testnet/tx/d58c49712a88d2682abfa0885f69531d7b619b4917458934ccdd737a45505e8a) |
| 21 | agent: agent_topup 100 bonds | 14867 | [`b2ce58afe40aa76fbb0a69cc692c772ca729f1b7feb6fde9726e043bb917abe9`](https://stellar.expert/explorer/testnet/tx/b2ce58afe40aa76fbb0a69cc692c772ca729f1b7feb6fde9726e043bb917abe9) |
| 22 | agent: agent_repay 100 PTSI | 60551 | [`4370ca921c38defa6531abfc4170fb69690c40d04a52444e255ed92aefd093ec`](https://stellar.expert/explorer/testnet/tx/4370ca921c38defa6531abfc4170fb69690c40d04a52444e255ed92aefd093ec) |
| 23 | **Failed on chain**: the agent calls mint for the user | 15021 | [`10f1c9a937fb78e448011178024454e7171dc0cd440e9444ae5804317f0b3b49`](https://stellar.expert/explorer/testnet/tx/10f1c9a937fb78e448011178024454e7171dc0cd440e9444ae5804317f0b3b49) |
| 24 | **Failed on chain**: the agent calls withdraw for the user | 14677 | [`c26a99e92b229305edef043e597deaed023a5a93a2c2df2ceb6ee6b636107607`](https://stellar.expert/explorer/testnet/tx/c26a99e92b229305edef043e597deaed023a5a93a2c2df2ceb6ee6b636107607) |
| 25 | user: revoke_agent | 3934 | [`f9b29d89ef605f2e222800dd803b6a2ab33356be085483df9db5e5ea8e5db006`](https://stellar.expert/explorer/testnet/tx/f9b29d89ef605f2e222800dd803b6a2ab33356be085483df9db5e5ea8e5db006) |
| 26 | frozen: faucet 500 TBOND | 87805 | [`388fe620e08b25046701bd94d853b451365efa78648299e68e2dfe4f0b133b01`](https://stellar.expert/explorer/testnet/tx/388fe620e08b25046701bd94d853b451365efa78648299e68e2dfe4f0b133b01) |
| 27 | frozen: deposit 400 bonds | 159649 | [`5b92f146d49869d610d137b5f0cd9abae2609ee4c61c8b48dd2ed16f4fd06ce2`](https://stellar.expert/explorer/testnet/tx/5b92f146d49869d610d137b5f0cd9abae2609ee4c61c8b48dd2ed16f4fd06ce2) |
| 28 | frozen: mint 100 PTSI | 28917 | [`4eb4eda929562e8897d6f8c36be99ab4ef2641e30f44e1bc62cea4f9489d62e2`](https://stellar.expert/explorer/testnet/tx/4eb4eda929562e8897d6f8c36be99ab4ef2641e30f44e1bc62cea4f9489d62e2) |
| 29 | healthy: faucet 300 TBOND | 87805 | [`834557566700e3899a5e27eab1207568209a318b36a5bbb86f66c41cd28023e4`](https://stellar.expert/explorer/testnet/tx/834557566700e3899a5e27eab1207568209a318b36a5bbb86f66c41cd28023e4) |
| 30 | healthy: deposit 200 bonds | 159649 | [`da8e7f3f3a8c650bfa20e7c2cc4bc5d6590cdab48aee891652f65d0fe026f6b3`](https://stellar.expert/explorer/testnet/tx/da8e7f3f3a8c650bfa20e7c2cc4bc5d6590cdab48aee891652f65d0fe026f6b3) |
| 31 | healthy: mint 50 PTSI | 28916 | [`364df50f5d1cbc8d10c1c5d1635f315d28496a28b1c7b587e6b8188fe64ef157`](https://stellar.expert/explorer/testnet/tx/364df50f5d1cbc8d10c1c5d1635f315d28496a28b1c7b587e6b8188fe64ef157) |
| 32 | issuer: freeze the user | 61753 | [`337217663a6187eb819c0ad89fd436d077bd1af06644f6c78c4dad9e2e7535b3`](https://stellar.expert/explorer/testnet/tx/337217663a6187eb819c0ad89fd436d077bd1af06644f6c78c4dad9e2e7535b3) |
| 33 | stranger: sync_freeze the frozen user | 6858 | [`f887d4b468da8ee7393ec9b568580412b4fea3e9a87be66981256e7fd5eb2380`](https://stellar.expert/explorer/testnet/tx/f887d4b468da8ee7393ec9b568580412b4fea3e9a87be66981256e7fd5eb2380) |
| 34 | frozen: repay 10 PTSI | 58423 | [`0df6573dfc2b7883b8d99760976595bf30af8eb1fc1c0019c48b790409f16b6f`](https://stellar.expert/explorer/testnet/tx/0df6573dfc2b7883b8d99760976595bf30af8eb1fc1c0019c48b790409f16b6f) |
| 35 | issuer: clawback 50 bonds from the vault | 3964 | [`b7314e08ad9701a2a72281406082aa012ac31f83bea755776fcad9ab2ee416c0`](https://stellar.expert/explorer/testnet/tx/b7314e08ad9701a2a72281406082aa012ac31f83bea755776fcad9ab2ee416c0) |
| 36 | stranger: sync_freeze books the loss | 68324 | [`d52df57104e7f2aa1db2589cce04ef81df8db3f5a8afa21d1753625556920d6f`](https://stellar.expert/explorer/testnet/tx/d52df57104e7f2aa1db2589cce04ef81df8db3f5a8afa21d1753625556920d6f) |
| 37 | healthy: withdraw 10 bonds | 12901 | [`577400d58e121a823ca59d3184274c16ed62e06f4c2001d03b8d1d1e752af058`](https://stellar.expert/explorer/testnet/tx/577400d58e121a823ca59d3184274c16ed62e06f4c2001d03b8d1d1e752af058) |
| 38 | issuer: unfreeze the user | 3748 | [`9a22c8216a498ef95da92733d57af85d2d531a0616ca6b06bbec8850bb627b06`](https://stellar.expert/explorer/testnet/tx/9a22c8216a498ef95da92733d57af85d2d531a0616ca6b06bbec8850bb627b06) |
| 39 | admin: release_position | 7863 | [`d039daff04a9152cf0e5d28446e897db192575eba18839ba1a7ae62e98433ff8`](https://stellar.expert/explorer/testnet/tx/d039daff04a9152cf0e5d28446e897db192575eba18839ba1a7ae62e98433ff8) |
| 40 | admin: set_exit_only true | 3855 | [`ebc12e562f316faebcbc3a252930e7f55edb884fc541678c0d05144071f4921c`](https://stellar.expert/explorer/testnet/tx/ebc12e562f316faebcbc3a252930e7f55edb884fc541678c0d05144071f4921c) |
| 41 | repay 10 PTSI in exit-only mode | 58424 | [`2fe7c7deaaedecc0989d065ce4f3438311187133b86ee54ab236df0a1d2ec71f`](https://stellar.expert/explorer/testnet/tx/2fe7c7deaaedecc0989d065ce4f3438311187133b86ee54ab236df0a1d2ec71f) |
| 42 | admin: set_exit_only false | 3855 | [`cff39941d98c3117254aedb2fec2883decb58fd030561e0fc21812065b99627b`](https://stellar.expert/explorer/testnet/tx/cff39941d98c3117254aedb2fec2883decb58fd030561e0fc21812065b99627b) |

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

A script since removed ran on 2026-12-27 on contracts of its own, deployed from
the Wasm of that day with a throwaway admin. The shared contracts were not touched.
The full output, with every transaction, is in
[evidence/security-demo.txt](evidence/security-demo.txt); what it shows and what
it shortens is in [security.md](security.md#shown-on-testnet).

## The loan that `pnpm judge` decodes

Made on 2026-12-31 by `pnpm record:judge-loan` with the throwaway account `GDLMS5NWUP5JM25MMZ7EQ2EDX7V6V5PXVUTXYQQACL7MCXCOPS7FG5FJ`. The signed envelopes, results and metadata are in [evidence/judge-loan.json](evidence/judge-loan.json); how they are checked is in [verification.md](verification.md#the-recorded-loan).

| Step | Ledger | Transaction |
|---|---:|---|
| 1,000 TBOND from the test faucet | 6535839 | [`72891ac01fb66cf1b5c50c6afcf2f6f6e5618cd4fb884c5c2afea571b74ff955`](https://stellar.expert/explorer/testnet/tx/72891ac01fb66cf1b5c50c6afcf2f6f6e5618cd4fb884c5c2afea571b74ff955) |
| 1,000 TBOND set aside in the vault | 6535840 | [`13edc861070c7ea07e7f91766162504cb620ce111aec1067f057cb68aa1161d6`](https://stellar.expert/explorer/testnet/tx/13edc861070c7ea07e7f91766162504cb620ce111aec1067f057cb68aa1161d6) |
| 500 PTSI issued | 6535841 | [`47f646507eaf12cc45082e167168ae7522e6c270f4f9aa908827527c2dad9580`](https://stellar.expert/explorer/testnet/tx/47f646507eaf12cc45082e167168ae7522e6c270f4f9aa908827527c2dad9580) |
| 500 PTSI more, over the limit of 976.50: failed with `AboveLimit` (4) | 6535842 | [`7f2d21a23af068a99748d07bbf6dfc8b3a4be7a893b03f1dd15146bdb61f9da5`](https://stellar.expert/explorer/testnet/tx/7f2d21a23af068a99748d07bbf6dfc8b3a4be7a893b03f1dd15146bdb61f9da5) |
| 500 PTSI paid back | 6535843 | [`7bdd19c0f48b988037bfb38d544daf3ebc39d18f0018db6d24159d28293f0337`](https://stellar.expert/explorer/testnet/tx/7bdd19c0f48b988037bfb38d544daf3ebc39d18f0018db6d24159d28293f0337) |
| 1,000 TBOND returned | 6535844 | [`e5c82b8fc17c3b4f3f24c2e908c6b97cc68077ecac0c6345068c25c20ca25134`](https://stellar.expert/explorer/testnet/tx/e5c82b8fc17c3b4f3f24c2e908c6b97cc68077ecac0c6345068c25c20ca25134) |

## Accounts that used the vault

`/accounts` counts the accounts that the current vault's events name, since its
deployment on 2026-12-31
([`1be2a86f…`](https://stellar.expert/explorer/testnet/tx/1be2a86f2e0da7e60f820c09eb6d6321e77a30be7701ab9bfddad292a9e6aec3)).
The record of the vault before it was last taken on that day and stays in the history of the file.
An account is one of three:

- **ours**, when it is in [evidence/our-accounts.json](evidence/our-accounts.json):
  the admin and reporter, the market maker, and the addresses that our scripts and
  recorded runs used; or when a transaction ties it to us, which
  [evidence/accounts.json](evidence/accounts.json) names under `decided`:
  - `sent`: an address on the list sent or paid for something that only that
    account can allow. Not used for passkey accounts, because the public site's
    sponsor pays for its visitors' too;
  - `created`: an address on the list created it;
  - `local`: its passkey signed on a copy of the site at `localhost`. The browser
    writes the site's address in what a passkey signs, and it stays on the network.
    Until 2026-12-27 18:00 UTC the repository was private, so only we could run one.
    A later signature of that kind decides nothing;
- **confirmed not ours**, when it is the account of a person named in
  [evidence/testers.json](evidence/testers.json), who agreed to be named
  ([what that proves](#named-testers));
- **cannot tell**, every other one. The test account button of the site and our
  own test runs make accounts the same way: Friendbot, the testnet's faucet,
  creates both, and each pays its own fees. Many of these are surely ours, and we
  cannot say which.

Accounts, not people. `pnpm record:accounts` extends
[evidence/accounts.json](evidence/accounts.json) with the events testnet still
keeps and counts them again. `pnpm judge` checks that its totals are those of its
events; with `--live` it also asks the network, reads the transaction of each decision again, counts the events apart from the
page's code and checks each named tester again.

### Builders

[evidence/builders.json](evidence/builders.json) lists public repositories that
build on the client package. It is empty until somebody does. Each entry:

| Field | What it holds |
|---|---|
| `name` | Name or handle, as stated |
| `repository` | The https address of a public git repository |
| `date` | The day it was added, `YYYY-MM-DD` |
| `built` | What they built, as stated ("not stated" when nobody said) |
| `relation` | Their relation to the author, as stated |
| `commit` | The commit that was read |
| `manifest` | At that commit, the `package.json` that lists `@aleregex/potosi-client` |
| `file` | At that commit, a source file that imports it |

`pnpm builders:add` writes it ([how](running.md#adding-a-builder)). `pnpm judge`
checks the shape of the list, and with `--live`, or with `pnpm builders:add
--check`, reads each repository again with git and no account: it still opens,
the recorded files at the recorded commit still list and import the package, and
so does some file of its default branch today.

What an entry shows: a repository that anybody can read, under another name than
the owner of this one, lists the package and has a line that imports it. What it
does not show:

- **That somebody else wrote it.** A second account of the author passes. The
  relation is written as it was stated, and nobody checked it.
- **That it works, is deployed or has a user.** Nothing is installed or run.
- **That the package it imports is ours.** Before it is published, the name can be
  installed from a tarball, or point anywhere.
- Where the repository belongs to the author on a host or under a name the check
  does not know, that it is not the author's.

### Reviews from outside

[evidence/reviews.json](evidence/reviews.json) lists the reviews that somebody
outside the project filed as an issue of this repository. It is empty until
somebody does. Each entry keeps the reviewer's own words on what they read, ran
and did not cover, the time, the tools, their relation to the author and whether
they were paid, the commits they name, and each finding with its title, severity
and place as they wrote them. Beside those it keeps what is ours: the state of
each finding, with its commit, test and command, or the reason.

`pnpm reviews:add` writes it ([how](running.md#recording-a-review-from-outside)).
`pnpm judge` checks its shape, that each fixed finding names a test that is
there, and that the pages say what it says. With `--live`, or with `pnpm
reviews:add --check`, each issue is read again: same author, same words.

What an entry does not show:

- **That it is an audit.** It is what one person read in the time they say.
- **That the reviewer is who they say, or is not paid.** Both are as stated. A
  second account of the author passes, unless it can write to the repository.
- **That a finding is fixed**, beyond the test it names. "Confirmed by the
  reviewer" says that they agreed, in a comment linked beside it.

### Named testers

[evidence/testers.json](evidence/testers.json) is a list, empty until somebody
agrees. Each entry has the name, the account, where the person agreed, the date,
their relation to the author as stated ("not stated" when nobody said), and the
transactions that set bonds aside, got dollars and gave them all back.
The relation of the first four was added later, by the author's own word: nothing checks it.
`pnpm testers:add` writes it ([how](running.md#adding-a-tester)) and refuses an
account that is ours or whose loan is not complete, bonds taken back included.

`pnpm judge` checks the list against the recorded events. With `--live`, or with
`pnpm testers:add --check`, each transaction is looked up on testnet: it
succeeded, in the recorded ledger, and names that account and the vault. For
whoever agreed in an issue, GitHub is asked whether the issue exists, is by that
user and names that account. When GitHub does not answer, the check says that it
could not check, and does not pass.

What a named tester shows: a GitHub user, or a person the author names, said that
this account is theirs, and the account made a loan. What it does not show:

- **That the account is theirs.** Accounts are public, and nobody signs anything to
  claim one: somebody could name an account that is not their own.
- **That they are independent of the author.** The relation is written as it was
  stated, and nobody checked it.
- **That a GitHub user is one person**, or who that person is.
- For an entry without an issue, that the person agreed at all: that is the
  author's word. The owner of a repository can also edit the text of an issue, and
  GitHub keeps the history of its edits.
