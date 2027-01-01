# Changelog

The contracts of Potosí deployed on Stellar testnet, newest first. The blocks below, and the notes under this paragraph, are about testnet; mainnet has one entry of its own, first.

- One block for each set of contracts that `deployments/testnet.json` has named. The date is the day the record was committed, not the day of the transactions.
- **Source** is the commit whose code was built again, on 2026-12-30 (testnet-10 on 2026-12-31), and gave the recorded Wasm hashes of the contracts marked new. The commit each was built from on the day was not recorded.
- **Findings** are those of [docs/security.md](docs/security.md#open-findings), by number. "Also fixed" are the problems without a number [there](docs/security.md#found-and-fixed).
- A **stand-in** is a contract of ours in the place of somebody else's ([docs/simulated.md](docs/simulated.md#testnet)). The pools run the code of Soroswap and Blend, and their Wasm hash was not recorded. Other contracts of those two are not listed, nor are those of rehearsals.
- Full hashes, and the commit that first recorded each id: [the list the test reads](tests/unit/testnet-deployments.fixture.json).

### mainnet (2027-01-01)

The first deployment on Stellar mainnet, with the author's own money, capped and **unaudited**. It runs the Wasm that testnet runs. Addresses and transactions: [the run, step by step](docs/mainnet-run.md) and [`deployments/mainnet.json`](deployments/mainnet.json).

- Price, PTSI and vault deployed, with caps of 35 PTSI per account and 60 in total. The bond is Etherfuse's USTRY, and the price feeds are RedStone's and Reflector's.
- A first loan of 32 PTSI, and a PTSI/USDC pool on Soroswap with the author's own liquidity.
- Bolivianos in and out through Pollar, from the app.
- The app has a Testnet | Mainnet switch, live on the published site. On mainnet people sign in through Pollar.
- The app buys USTRY on Stellar's exchange and swaps PTSI and USDC in the pool.
- One wallet walked from bolivianos to a loan swapped for USDC. One cash-out to a bank after that failed; the next one completed. Then it paid the loan back and unlocked its bond, from the app.

Still open:

- The first loan is not paid back.
- Selling USTRY has not been signed from the app.
- The admin signs with one key, and the brakes were not tried.
- No audit.

## testnet-10 (2026-12-31)

Recorded in `e1e407e`. Source: reproduced from `e1e407e`. The pools were recorded in `29c0710`.

- Price: a bond that one feed quotes is accepted, up to 70% and inside tighter bounds. The app's bond keeps its three sources.
- Vault: giving back a part or adding bonds stops the clock of `close` when the loan is surely under the line.
- Vault: a report that nobody acted on runs out, two days after the loan could first be closed.
- PTSI, the sources and the desk are new instances of the same code.

Findings closed:

- S-2, all but a relapse within three days: an old clock closed a position without a new 24 hours

| Contract | ID | Wasm | |
|---|---|---|---|
| Bond | `CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI` | `d5f15168` | kept |
| Price | `CBVAOGRWLH4F3FE6AJAB6ZMBV2NZTY7BLFWQHPLFRZXXLTMSQGGSLPOX` | `9a05454f` | new |
| PTSI | `CAVP4LEDUAKR6LBU7QCXATNK5S7HAULUI5JNIGLGZP3IRUUYMBB5HDDF` | `0233fab8` | new |
| Vault | `CCKHGRVGSRCVIDKZ4GKOGLFJCTH32WXMXMUC5HSJVZTQZ7NBYZYLHWC2` | `57aacd47` | new |
| Reflector stand-in | `CBG4R3YLSNV4URCUIGPY54HNGPJRUE5QBIQMYXDASOOYLX3RYUY72AGS` | `67b28f01` | new |
| RedStone stand-in | `CDN6BXM7BRBQJNVTSDFHYEYQLSBRGT55RLW2SH74XAXXCQ2K5455OXCY` | `67b28f01` | new |
| Chainlink stand-in | `CAV3YCHN6HVCC4TUDRNDZROVI5GX4K7X6IGRTYPSVUVGBG3I2CVOEJEU` | `67b28f01` | new |
| Desk stand-in | `CAOU4HA6Z7ZZJYR6ESW23N44O6Z5RUWVXXQNXKZBKELBH74QCQYFRJ7M` | `a21349ce` | new |
| Desk test USDC (TUSDC) | `CACQG7HLC7YQJH3VIPVIYAU23MZYXTABYHX2SSK6V6U37AXHVD2G3EFD` | `d5f15168` | new |
| Soroswap pool | `CANK2YZCD2ETS5JWF4ZGYN66W4B2A4H7S5IBCVYUH3GTQQTAON5KVJDZ` | not recorded | new |
| Blend pool | `CC2A3BGIRQSF5ZSXG7YYR3C4B7VUKH7VEGP3RGZN7F3NSL3STBH6MZY6` | not recorded | new |
| Blend price stand-in | `CBPPHHZSV5IKVPDT4RBC2RILZEBBW7LS4UCA5CPYW5FWDZN4LJUEIBNQ` | `67b28f01` | kept |

## testnet-09 (2026-12-30)

Recorded in `64e7be6`. Source: reproduced from `64e7be6`. The pools were recorded in `ab471c5`.

- Price: a change of the parameters, the reporter or the sources waits five days on chain, can be cancelled, and must stay inside bounds in the code.
- Price: it remembers the official values of thirty days, the newest reading must agree with the official value too, more than half of the sources must answer, and the admin can suspend the reporter at once.
- Price: readings count for up to 12 hours; before, 2 hours.
- Vault: `sell` pays the lower of the official value and the market, `redeem` charges the higher, and the new `exit` redeems without asking the sources.
- Price and vault: the admin can be replaced, in two steps five days apart. PTSI, the sources and the desk are new instances of the same code.

Findings closed:

- S-5: a silent reporter made redemptions pay too many bonds
- S-6: bonds bought below the accrual price could be sold to the vault
- S-10, all but one point: configuration that should not be accepted
- S-12: a dust redemption made a full repayment fail
- S-14: moving the value down and up drained the reserve
- S-15: changing the price rules had no delay
- S-16, in the app and not in a contract (`d2c9c48`): its refresh made the sources repeat a false value
- S-19: `settle` followed a value that nothing checked
- S-20: a minority of the sources could become the market

| Contract | ID | Wasm | |
|---|---|---|---|
| Bond | `CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI` | `d5f15168` | kept |
| Price | `CDUBSHKISQTNHVLXVHGUIV4WECR4Q62ONZQV2BQ3SUWVF6JM6MYAKB2C` | `0f6948f3` | new |
| PTSI | `CDBM5FTPZBIB3Y3THBELBFF2RGAWUSJSLVLAV3OP5VCHZNCQJ5OH3ISK` | `0233fab8` | new |
| Vault | `CAYS4C5DUV645DKXAOUDFONPSWOSJBABYGLW46PF2LEFRLYFFPILZUKK` | `51669cfd` | new |
| Reflector stand-in | `CD6J6LT6TCPLODGLEYLQCHWSIEXOSIYRNSVXIUGJVXLTMHRYIMAHY7LE` | `67b28f01` | new |
| RedStone stand-in | `CATPSDYHRS7ZPTIALRLOFOC44UVNEAAG5THXSJHFCSZASRVRE5SMGM3D` | `67b28f01` | new |
| Chainlink stand-in | `CDFYBQYEWD3PTMY33D2JEUSL3SOYL3ROSEKXLMSV2K567A3I2RBDHDHM` | `67b28f01` | new |
| Desk stand-in | `CDEQZT3GB34U5DN4Y774ZTJ6YDS24DSKJVUIUXCGNBBEN7M2TJACZDND` | `a21349ce` | new |
| Desk test USDC (TUSDC) | `CAMS6TS2PEHTVCXKOGEZZASDY6UYM6P6H2QR54VHQPMNYNIGRGEXROOW` | `d5f15168` | new |
| Soroswap pool | `CBBYXCCO5TQR6JWXM6FRTWCEE6J5WDI3A2PVMRD6RQL2SDGO5WZC7MKK` | not recorded | new |
| Blend pool | `CCEW2UZNNXYIZXQIEN2YYJVBULIYQWRJW3UUGVMNB4B3JM7EVTGT5PPK` | not recorded | new |
| Blend price stand-in | `CBPPHHZSV5IKVPDT4RBC2RILZEBBW7LS4UCA5CPYW5FWDZN4LJUEIBNQ` | `67b28f01` | kept |

## testnet-08 (2026-12-28): stand-ins only

Recorded in `8570f86`. Source: reproduced from `8570f86`.

- A desk, a stand-in for the bond's issuer, sells test bonds for test USDC at the official value.
- Its test USDC, TUSDC, is a token of ours: the code of the test bond under another name.
- Nothing else was deployed. The source of the price contract and the vault had moved on by this commit; testnet had not.

Findings closed: none with a number.

| Contract | ID | Wasm | |
|---|---|---|---|
| Bond | `CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI` | `d5f15168` | kept |
| Price | `CAMZWJNXU4IBIOBXMM4PNNDSLVVLGZQH72YQPNQGS6SUC64B5MCXF3NX` | `2be3820b` | kept |
| PTSI | `CC2PIQ2JL2KIJKLRG2BLWBA66IPSN5OPEDDP4UYWYUDZ6LM6Q53TIHKN` | `0233fab8` | kept |
| Vault | `CAHKIPKKND3FAHTXVU7YII23ASGWAK5TXG53B35UO4ZMEJT3N2GZFMIT` | `cc50db74` | kept |
| Reflector stand-in | `CBRO3B4VGH255VO5LXZZAX33QLSDGPTTICHKUZSZDQ3MFPLS47FT6LQZ` | `67b28f01` | kept |
| RedStone stand-in | `CAAENWKXXUPEN6NYAQFHYTZNWAW2QEFJU66WRSOVH3MZ2FK23QC6CPTM` | `67b28f01` | kept |
| Chainlink stand-in | `CD5HLHDCNWWIEUCLLSNRMMCZTVWH4YUY74TMWWEEWNQEKCNDPMJK6QP7` | `67b28f01` | kept |
| Desk stand-in | `CBCAA6WFCJSPLLF2HL5KC2Z2XUMEB3MJGJCIAA6CFYSAD4MNQ2JCQQRF` | `a21349ce` | new |
| Desk test USDC (TUSDC) | `CAM22JJACCV56ER2BU4STVE3HT52RO45XCTA6D2NHYI2KANOBNYRVFPG` | `d5f15168` | new |
| Soroswap pool | `CA4N5VGZIKYUHTKQNWIQ53QMPKKMONKX4NINDHGDE2YCAFNX2ZJSKIOO` | not recorded | kept |
| Blend pool | `CA7BH4WW6SLWOBQIONR5BL2NZCCAPBYECM3MDFKMRXSOPLLFZUSK73DM` | not recorded | kept |
| Blend price stand-in | `CBPPHHZSV5IKVPDT4RBC2RILZEBBW7LS4UCA5CPYW5FWDZN4LJUEIBNQ` | `67b28f01` | kept |

## testnet-07 (2026-12-28): stand-ins only

Recorded in `a32e750`. Source: reproduced from `a32e750`.

- The three price sources are new instances of the same code, with an admin of their own. The price contract was pointed at them.
- Nothing else was deployed. The source of the price contract and the vault had moved on by this commit; testnet had not.

Findings closed: none with a number.

| Contract | ID | Wasm | |
|---|---|---|---|
| Bond | `CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI` | `d5f15168` | kept |
| Price | `CAMZWJNXU4IBIOBXMM4PNNDSLVVLGZQH72YQPNQGS6SUC64B5MCXF3NX` | `2be3820b` | kept |
| PTSI | `CC2PIQ2JL2KIJKLRG2BLWBA66IPSN5OPEDDP4UYWYUDZ6LM6Q53TIHKN` | `0233fab8` | kept |
| Vault | `CAHKIPKKND3FAHTXVU7YII23ASGWAK5TXG53B35UO4ZMEJT3N2GZFMIT` | `cc50db74` | kept |
| Reflector stand-in | `CBRO3B4VGH255VO5LXZZAX33QLSDGPTTICHKUZSZDQ3MFPLS47FT6LQZ` | `67b28f01` | new |
| RedStone stand-in | `CAAENWKXXUPEN6NYAQFHYTZNWAW2QEFJU66WRSOVH3MZ2FK23QC6CPTM` | `67b28f01` | new |
| Chainlink stand-in | `CD5HLHDCNWWIEUCLLSNRMMCZTVWH4YUY74TMWWEEWNQEKCNDPMJK6QP7` | `67b28f01` | new |
| Soroswap pool | `CA4N5VGZIKYUHTKQNWIQ53QMPKKMONKX4NINDHGDE2YCAFNX2ZJSKIOO` | not recorded | kept |
| Blend pool | `CA7BH4WW6SLWOBQIONR5BL2NZCCAPBYECM3MDFKMRXSOPLLFZUSK73DM` | not recorded | kept |
| Blend price stand-in | `CBPPHHZSV5IKVPDT4RBC2RILZEBBW7LS4UCA5CPYW5FWDZN4LJUEIBNQ` | `67b28f01` | kept |

## testnet-06 (2026-12-27)

Recorded in `63e94d7`. Source: reproduced from `63e94d7`. The pools were recorded in `c704778`.

- Bond: it answers `authorized`, the name a Stellar asset uses.
- Vault: it asks the bond for `authorized` in place of `is_frozen`, so it can work with a Stellar asset. An account without a trustline is not frozen.
- PTSI: a new instance of the same code. The price contract and its sources stay.

Findings closed: none with a number.

Also fixed: a vault for a Stellar asset would have refused every deposit (`dfc708c`).

| Contract | ID | Wasm | |
|---|---|---|---|
| Bond | `CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI` | `d5f15168` | new |
| Price | `CAMZWJNXU4IBIOBXMM4PNNDSLVVLGZQH72YQPNQGS6SUC64B5MCXF3NX` | `2be3820b` | kept |
| PTSI | `CC2PIQ2JL2KIJKLRG2BLWBA66IPSN5OPEDDP4UYWYUDZ6LM6Q53TIHKN` | `0233fab8` | new |
| Vault | `CAHKIPKKND3FAHTXVU7YII23ASGWAK5TXG53B35UO4ZMEJT3N2GZFMIT` | `cc50db74` | new |
| Reflector stand-in | `CBBLZT76BDNJBG5F5VUFQGRD5TZFNA6UJOEIQ425Q73AORLCWSHW5DE3` | `67b28f01` | kept |
| RedStone stand-in | `CBFG5FNLJKIR5ZTWHNJW72JH2TUCWT3Z274AM3WM74WE44NTNFQJFJYP` | `67b28f01` | kept |
| Chainlink stand-in | `CDN3QL2A5FZC7NDYBCIG5Q7C7G2VYOXNON7TMEDW54CTR6WUG6SQQRJJ` | `67b28f01` | kept |
| Soroswap pool | `CA4N5VGZIKYUHTKQNWIQ53QMPKKMONKX4NINDHGDE2YCAFNX2ZJSKIOO` | not recorded | new |
| Blend pool | `CA7BH4WW6SLWOBQIONR5BL2NZCCAPBYECM3MDFKMRXSOPLLFZUSK73DM` | not recorded | new |
| Blend price stand-in | `CBPPHHZSV5IKVPDT4RBC2RILZEBBW7LS4UCA5CPYW5FWDZN4LJUEIBNQ` | `67b28f01` | kept |

## testnet-05 (2026-12-24)

Recorded in `75ddd92`. Source: reproduced from `75ddd92`.

- Price: at least an hour between two reports, and no value more than 1% away from any in force in the last 24 hours.
- Price: deployed with an accrual rate of 0.0000800 a day, and its storage is extended for 30 days instead of the network's maximum.
- Vault: the new `settle` pays, with the borrower's own bonds, debt that no PTSI exists to repay.
- PTSI and the sources are new instances of the same code.

Findings closed:

- S-1: quick reports lowered the value without limit
- S-3: with issuance stopped, the last borrower could not get the PTSI to repay

Also fixed: the storage of the price contract was extended to the network's maximum, which costs more (`90f4a02`).

| Contract | ID | Wasm | |
|---|---|---|---|
| Bond | `CAQ7CXVHO6KDBONQJUDUY7GZ4GKRWU52TUPJRX4RAOHZF7IV4PO6VIAY` | `31b965a4` | kept |
| Price | `CAMZWJNXU4IBIOBXMM4PNNDSLVVLGZQH72YQPNQGS6SUC64B5MCXF3NX` | `2be3820b` | new |
| PTSI | `CD2OXLLM3S7WL6Y65XDIVFRNW4TNKYFCQIQFV7AEIRQUSGCV4JPVZEKX` | `0233fab8` | new |
| Vault | `CDNL7T5L3H7SNPK4GFJ2RWDURP3UH3LKNMPL3R2P6BELQ52EHMJG655S` | `5b220767` | new |
| Reflector stand-in | `CBBLZT76BDNJBG5F5VUFQGRD5TZFNA6UJOEIQ425Q73AORLCWSHW5DE3` | `67b28f01` | new |
| RedStone stand-in | `CBFG5FNLJKIR5ZTWHNJW72JH2TUCWT3Z274AM3WM74WE44NTNFQJFJYP` | `67b28f01` | new |
| Chainlink stand-in | `CDN3QL2A5FZC7NDYBCIG5Q7C7G2VYOXNON7TMEDW54CTR6WUG6SQQRJJ` | `67b28f01` | new |
| Soroswap pool | `CDD2U4PIWARPKOQYDDI3HK2IR22LSSMYHPY22YNBBBT77WHDWB34VPWL` | not recorded | new |
| Blend pool | `CCOBT2BEENVBSXJVOW6KS3R4XLTICQ77QE4HQF4PRYH64ZHGBXZI6LCG` | not recorded | new |
| Blend price stand-in | `CBPPHHZSV5IKVPDT4RBC2RILZEBBW7LS4UCA5CPYW5FWDZN4LJUEIBNQ` | `67b28f01` | kept |

## testnet-04 (2026-12-24)

Recorded in `52bb9b7`. Source: reproduced from `e8cbd35`, whose contract code outside the tests is that of `52bb9b7`. The pools were recorded in `1c84646` (Soroswap) and `617e44d` (Blend).

- Vault: a loan can be closed only over a fixed line, 92% of its bonds' value, whatever the age of the official value. Before, old data alone could put a loan over the limit.
- PTSI: a new instance of the same code.
- Later, without a new deployment, the accrual rate of the price contract was lowered from 0.0001000 to 0.0000800 a day (`45e4f99`).

Findings closed: none with a number.

Also fixed: loans could be closed only because the price data was old (`e8cbd35`).

| Contract | ID | Wasm | |
|---|---|---|---|
| Bond | `CAQ7CXVHO6KDBONQJUDUY7GZ4GKRWU52TUPJRX4RAOHZF7IV4PO6VIAY` | `31b965a4` | kept |
| Price | `CC7XWBQGQ356VGBJXWDWHJH6DV4CF56IHCSIUNLYYW4GR3Z57LCF5XIC` | `e1ce1fbe` | kept |
| PTSI | `CDBAWJLVW4XGDXLWWXHE7QKU643G5NDIY3BO7YHGQONZMRZ3O5HB5T6F` | `0233fab8` | new |
| Vault | `CB7VIP7GW3ED7JQCDGLTLOSKMZKLDQYR6HS73IMFSCQJOY4XZXI3EZU7` | `1d0abe17` | new |
| Reflector stand-in | `CBK6K2VTLUILSYQD7MOENHFGV6OUQMLHGAJKB6CN7SP76L3UPSTBF6UH` | `67b28f01` | kept |
| RedStone stand-in | `CCTYGLM7HRVKUVCXOSQDZU3INBRVW2MNN7K4PQEFTYRA3KTRCK3YMRZJ` | `67b28f01` | kept |
| Chainlink stand-in | `CCQUI4CWFEGXT635PKUBVU7HST5S6LI63JYUIC27WR75UTNCQT7EZOJT` | `67b28f01` | kept |
| Soroswap pool | `CBBTWAS2JBVYKNZLWXCR5ZRH2PTJGJJMBYJHNZXDXU35HKH4EEJ37PDW` | not recorded | new |
| Blend pool | `CAZLZTMU3TSXGFTNNAH4T3Z3MV2ZKEWYVGG6ESG2OHZHC6WLU4RA54RD` | not recorded | new |
| Blend price stand-in | `CBPPHHZSV5IKVPDT4RBC2RILZEBBW7LS4UCA5CPYW5FWDZN4LJUEIBNQ` | `67b28f01` | kept |

## testnet-03 (2026-12-24)

Recorded in `7511b29`. Source: reproduced from `7511b29`. The Soroswap pool was recorded in `fe6f954`. The Blend pool and its price stand-in were first recorded in `ab15762`, already as superseded.

- Vault: `sync_freeze` books a freeze or a clawback by the bond's issuer, and exits wait until a loss is booked.
- Vault: an exit-only mode, `write_off_loss` and `release_position` for the admin.
- Vault: a user can let an agent add bonds or repay, within limits.
- Vault and PTSI: storage is extended for 30 days instead of the network's maximum.

Findings closed: none with a number.

Also fixed: no operation noticed a clawback (`3acad70`); storage was extended to the network's maximum, which costs more (`0f19748`, `90f4a02`).

| Contract | ID | Wasm | |
|---|---|---|---|
| Bond | `CAQ7CXVHO6KDBONQJUDUY7GZ4GKRWU52TUPJRX4RAOHZF7IV4PO6VIAY` | `31b965a4` | kept |
| Price | `CC7XWBQGQ356VGBJXWDWHJH6DV4CF56IHCSIUNLYYW4GR3Z57LCF5XIC` | `e1ce1fbe` | kept |
| PTSI | `CANZ7X3Z6V6I4EU4YXU4RQBJRHZFHQEB25PZKSSNUXAMSPVLAUKYYAWQ` | `0233fab8` | new |
| Vault | `CCEFDIJ73CCL2PY7EXKIL2TAGDBKESUFPN7FM3E62CEZR2HICI2LG43X` | `0a13df6a` | new |
| Reflector stand-in | `CBK6K2VTLUILSYQD7MOENHFGV6OUQMLHGAJKB6CN7SP76L3UPSTBF6UH` | `67b28f01` | kept |
| RedStone stand-in | `CCTYGLM7HRVKUVCXOSQDZU3INBRVW2MNN7K4PQEFTYRA3KTRCK3YMRZJ` | `67b28f01` | kept |
| Chainlink stand-in | `CCQUI4CWFEGXT635PKUBVU7HST5S6LI63JYUIC27WR75UTNCQT7EZOJT` | `67b28f01` | kept |
| Soroswap pool | `CBGCZ7EIH6EIWHGATIUIASE3BKCBPMYZORQSJS4KO32XEIBQU7TMHBBJ` | not recorded | new |
| Blend pool | `CBOTU5VL7Y6CXFTLDJZKTFM375AIYZZ5F3MLDLFJQCUATLMMZXQI64DX` | not recorded | new |
| Blend price stand-in | `CBPPHHZSV5IKVPDT4RBC2RILZEBBW7LS4UCA5CPYW5FWDZN4LJUEIBNQ` | `67b28f01` | new |

## testnet-02 (2026-12-24)

Recorded in `286f1da`. Source: reproduced from `286f1da`.

- PTSI, the dollar token, and the vault: deposit, mint, pay, repay, withdraw, sell, redeem, redeem from a position, and close.
- The test bond enters the record. Its deployment was first written down in `4897a33`, on 2026-12-23.
- The price contract and its sources stay.

Findings closed: none with a number.

| Contract | ID | Wasm | |
|---|---|---|---|
| Bond | `CAQ7CXVHO6KDBONQJUDUY7GZ4GKRWU52TUPJRX4RAOHZF7IV4PO6VIAY` | `31b965a4` | new |
| Price | `CC7XWBQGQ356VGBJXWDWHJH6DV4CF56IHCSIUNLYYW4GR3Z57LCF5XIC` | `e1ce1fbe` | kept |
| PTSI | `CBWTG7L6Z4FBUMIGAI4GFQVVBJP6ZFACN2O72HFPQLSURZNCAIA6ZGPH` | `9a163e85` | new |
| Vault | `CDPZA22OSJPFXAS4WTPGEGYVNLR5OOSMEDRCWBSCM7IDMA3A52EGX26D` | `f493dc20` | new |
| Reflector stand-in | `CBK6K2VTLUILSYQD7MOENHFGV6OUQMLHGAJKB6CN7SP76L3UPSTBF6UH` | `67b28f01` | kept |
| RedStone stand-in | `CCTYGLM7HRVKUVCXOSQDZU3INBRVW2MNN7K4PQEFTYRA3KTRCK3YMRZJ` | `67b28f01` | kept |
| Chainlink stand-in | `CCQUI4CWFEGXT635PKUBVU7HST5S6LI63JYUIC27WR75UTNCQT7EZOJT` | `67b28f01` | kept |

## testnet-01 (2026-12-23)

Recorded in `3d6ac20`. Source: reproduced from `3d6ac20`.

- The first price contract: an official value signed by a reporter, a conservative accrual between reports, and the median of the price sources.
- Three price sources, stand-ins of ours for Reflector, RedStone and Chainlink.

Findings closed: none with a number.

| Contract | ID | Wasm | |
|---|---|---|---|
| Price | `CC7XWBQGQ356VGBJXWDWHJH6DV4CF56IHCSIUNLYYW4GR3Z57LCF5XIC` | `e1ce1fbe` | new |
| Reflector stand-in | `CBK6K2VTLUILSYQD7MOENHFGV6OUQMLHGAJKB6CN7SP76L3UPSTBF6UH` | `67b28f01` | new |
| RedStone stand-in | `CCTYGLM7HRVKUVCXOSQDZU3INBRVW2MNN7K4PQEFTYRA3KTRCK3YMRZJ` | `67b28f01` | new |
| Chainlink stand-in | `CCQUI4CWFEGXT635PKUBVU7HST5S6LI63JYUIC27WR75UTNCQT7EZOJT` | `67b28f01` | new |
