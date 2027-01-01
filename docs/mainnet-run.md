# The run on mainnet, step by step

Potosí's contracts are on Stellar mainnet. On 2027-01-01 (UTC) the author deployed them, opened a first loan with their own money, and moved bolivianos in and out through the app. Later one wallet walked [from bolivianos to a loan and back out of it](#the-path-with-one-wallet) from the app. The vault is capped and the contracts are **unaudited**. **The admin still signs with one key:** two of three is not set, and the brakes were not tried on mainnet.

The records are [`deployments/mainnet.json`](../deployments/mainnet.json), [`evidence/cash-orders.json`](evidence/cash-orders.json) and [`evidence/mainnet-one-wallet.json`](evidence/mainnet-one-wallet.json). The links below go to a public explorer, so each transaction can be read without this repository.

## The contracts

| What | Contract or account | Wasm SHA-256, as in `deployments/wasm` |
|---|---|---|
| Price | [`CCE2OR…`](https://stellar.expert/explorer/public/contract/CCE2ORYIHD7AIEDPPN6QNB64VQ56UL2NM3IHA7B3PCYFYWWV3IHYPTUW) | `9a05454f6da22c7fc356b1759584385ea493f56f5606a56bb9bec584a5b7a0ec` |
| PTSI, the dollar | [`CBLMAG…`](https://stellar.expert/explorer/public/contract/CBLMAGUP2IHRVUYLMB6KNFFFO2RKSHDPCDDC32AEJJI7EBR4Y3UVIUZI) | `0233fab84dd40c9033bc36044839109a1b8972ae8e64c3336e78f3d7b9b77c72` |
| Vault | [`CB6NWH…`](https://stellar.expert/explorer/public/contract/CB6NWHR472WV4NL74Y75RQVRUNFER6VALFGCYXWQTGVXAEWT2V4LTPWK) | `57aacd47b99acf2fbd697d75880bcaeb59103e3dd962af85e9fe6b1896af3137` |
| The bond, USTRY, issued by Etherfuse | [`CBLV4A…`](https://stellar.expert/explorer/public/contract/CBLV4ATSIWU67CFSQU2NVRKINQIKUZ2ODSZBUJTJ43VJVRSBTZYOPNUR) | not ours |
| Price feed, RedStone | [`CBMGLK…`](https://stellar.expert/explorer/public/contract/CBMGLKUQZVSAIL5CPDDAWSUY7MAKXISHMOZEVLMBUWBMFGHRJSR4WYRF) | not ours |
| Price feed, Reflector | [`CALI2B…`](https://stellar.expert/explorer/public/contract/CALI2BYU2JE6WVRUFYTS6MSBNEHGJ35P4AVCZYF3B6QOE3QKOB2PLE6M) | not ours |
| PTSI/USDC pool on Soroswap | [`CCZDZZ…`](https://stellar.expert/explorer/public/contract/CCZDZZO6SZY3CFQWCNGLADYQTECFBISG2Q7TLITY6ZZIY73S7XUHIMGI) | not ours |
| Admin of the three contracts | [`GBLT…7FVC`](https://stellar.expert/explorer/public/account/GBLTKIXPV7E6HTLBMSYN4DNQ7OGWE6WURJVU7LGEAKG7YPJ7GOXJ7FVC) | one key |
| Borrower | [`GC4S…C7LH`](https://stellar.expert/explorer/public/account/GC4SHO6DK7J6NZQKGLBEBBNVJ2U2NQK5QGDHXCOLLJDU7YETMECFC7LH) | |
| Reporter of the official value | [`GCKG…RTTO`](https://stellar.expert/explorer/public/account/GCKGJITYYJZGEI5SEPXPVXSVYGXRGULB2CVFUTLYD2QXENO4INTPRTTO) | |

The caps of the vault are 35 PTSI per account and 60 in total. A vault's caps cannot be changed.

## Deploying

These and the loan were sent by hand with the `stellar` CLI, from keys in the owner's keychain. No script of this repository sends a transaction to mainnet. The [step numbers](mainnet.md#the-steps) are those of the plan.

| Step | What | Transaction |
|---:|---|---|
| 1 | Upload the price contract's code | [`26519eae…`](https://stellar.expert/explorer/public/tx/26519eae57f4f5d09f0ab1aa2ce17e63a4a1349f5f6e45ec18ec5ad4a224f361) |
| 2 | Upload PTSI's code | [`3fb6128c…`](https://stellar.expert/explorer/public/tx/3fb6128c6d5957107f2752f85261734fd796a3ca6e97856e939454fc5d69e235) |
| 3 | Upload the vault's code | [`ba3cbe9c…`](https://stellar.expert/explorer/public/tx/ba3cbe9c188e6f155ea6e6c116bd7f19a03a9fab19b755fd76b92ea8e2c77062) |
| 4 | Deploy the price contract, with its first official value | [`555a62c6…`](https://stellar.expert/explorer/public/tx/555a62c64792980634464cb5573cf9a1083c0ec2bb198cb79629b9acafe99316) |
| 5 | Deploy PTSI | [`bf94df59…`](https://stellar.expert/explorer/public/tx/bf94df5928917acda5d0de3669f760762f454e96a745ce4d913648650542c55e) |
| 6 | Deploy the vault with both caps | [`61bfb70b…`](https://stellar.expert/explorer/public/tx/61bfb70b22f4f15da6725c90d0cf49aab77bccc6af057d56e57026e20ebb97be) |
| 7 | Name the vault in PTSI, once | [`33202fc8…`](https://stellar.expert/explorer/public/tx/33202fc89794328076e4b191c5441b7379e180b2051c33158320928c7ff61752) |
| | Open the borrower's account | [`989ecb4f…`](https://stellar.expert/explorer/public/tx/989ecb4feb24beb10158b8084557b7e7329b121c64275b4df65d5149e662ab42) |
| | Open the reporter's account | [`26c699f0…`](https://stellar.expert/explorer/public/tx/26c699f0e39627e46473e6aeb56f86352203d9af18c1a3940b2f094275fec473) |

## The first loan

| Step | What | Transaction |
|---:|---|---|
| 9 | Open the USDC trustline | [`18c0f9be…`](https://stellar.expert/explorer/public/tx/18c0f9bea76d78f70cb273857c65af535d7b5c78d7570f04ee287daf17b61ee0) |
| 10 | Open the bond's trustline | [`bfc1a22b…`](https://stellar.expert/explorer/public/tx/bfc1a22bfe3cf92957c4e9a659582b8c7bf0a9a37f2e12a9d6e62f1186a99372) |
| 11 | Buy 39.605 USTRY for 43 USDC on Stellar's exchange | [`1e093f31…`](https://stellar.expert/explorer/public/tx/1e093f31dafd14f937db61c7802058aca1550847edf2a6741a26615ac9bb05e8) |
| 12 | Deposit 1 bond | [`cb25385c…`](https://stellar.expert/explorer/public/tx/cb25385ca811a1e7a359db79ebee7766bce0e6236715cf9c4ae4021ae971a2a4) |
| 12 | Withdraw it, to try the way out | [`5ab2a5ab…`](https://stellar.expert/explorer/public/tx/5ab2a5ab67fa444680ddb1be787062d23b07d3134dba3019875ed8b05a994a9d) |
| 12 | Deposit it again | [`adb14cbd…`](https://stellar.expert/explorer/public/tx/adb14cbdcbc70e793bfc27eace860b9198ada461c6847c1c443246dfe57fe8e2) |
| 13 | Deposit 36 more: 37 locked | [`5f608f38…`](https://stellar.expert/explorer/public/tx/5f608f3867f288752930fbfa74ffa8d418323c83398ad0d0450a25c406c84f4e) |
| 14 | Sell 2 bonds to the vault, as its reserve | [`ce409664…`](https://stellar.expert/explorer/public/tx/ce409664accf23d63e429d63669b4ee44e34815358cfb43b746426b7c7eb2d57) |
| 15 | Borrow: mint 30 PTSI | [`d6ae7d9e…`](https://stellar.expert/explorer/public/tx/d6ae7d9e2921bf4dda5ab46f1de4c88bf6c14a52ee7059a901456eac8a348d22) |
| 16 | Pay 2 PTSI to the reporter's account: the debt is 32 | [`a18a98df…`](https://stellar.expert/explorer/public/tx/a18a98dfc3632ad1da50071a3c7824e6c012878866dfc7997295afee7ee55c53) |
| 17 | Seed the PTSI/USDC pool with 30 and 30 | [`809ab952…`](https://stellar.expert/explorer/public/tx/809ab952cc5e96599ab777d91b0d2eff1debc83139ae98d016cf696de36fdfbf) |

After the run the position held 37 bonds and owed 32 PTSI, and this loan is still open. The liquidity of the pool comes from the borrower's own account, so it is the author's. At that moment the pool asked 1.0375957 PTSI for 1 USDC, about 3.76% over one for one. That was a quote: no swap was sent.

## Bolivianos in and out

The orders were made from the app's own screen on mainnet. Pollar operates the ramp and chooses the company that makes each payment; **the author works with Pollar**. The receipts name KOYWE as the payee. Pollar's fee is 0.35 USD per order, which the app pays from its credits. These orders belong to [`GCT7…IM5E`](https://stellar.expert/explorer/public/account/GCT7D6S5VTFGEURS6ZYIO33YZRPQMA3LNWB4GEOHDFDXZGWTA4EPIM5E), **not the account of the first loan**: both are accounts of the same person. The same wallet then walked [the path below](#the-path-with-one-wallet).

| Order | In | Out | How long | Stellar | Polygon |
|---|---|---|---|---|---|
| `cmycebezg03kp0ilh4blkyf86` | 29 BOB by QR | 2.414654 USDC | 2 minutes from order to completion | [`bb3109cf…`](https://stellar.expert/explorer/public/tx/bb3109cfbc245abd5edcb2a7cf93485f43c541c206457e7a24c898ff49b2638e) | [`0xc6bb26e0…`](https://polygonscan.com/tx/0xc6bb26e01167890dddec60394cd7441ac70bfeb1849b51af13f417def874d82a), [`0xd4d1af02…`](https://polygonscan.com/tx/0xd4d1af025bc4cb6a0700519a3baefa4e1b357b76508d72a5076dd2bc3bc6b37d), [`0x9f52e9e3…`](https://polygonscan.com/tx/0x9f52e9e3f965afa48089da31000fb09428cf236f3990afb625be71a35f0d6330) |
| `cmycejfhd03eg0ir43dra2wti` | 1 USDC | 11.95 BOB to a bank account | not recorded | [`aa4f28c8…`](https://stellar.expert/explorer/public/tx/aa4f28c8ff7a5f9c629439b5801e1ef84766aed422bfd2895ef0b57c500883ab), [`097043cd…`](https://stellar.expert/explorer/public/tx/097043cdda452ddb527b61fe88a5ec634b42ab52b05c15f80980a86b3ba1714b) | [`0x934aed68…`](https://polygonscan.com/tx/0x934aed68e6dcad8bf555908379a9c7b0e68362e1803d8ce7d0e46aeb85b25a88), [`0x68571222…`](https://polygonscan.com/tx/0x6857122254163c84fc4d0b72b0954a70188e20b2b93ce6f1f03f7bdc5db0797a) |
| `cmycf4hfd03fu0ir4gpvxo7ss`, from Receive > Local currency on the home | 50 BOB by QR | 4.163197 USDC | 73 seconds from the bank transfer to the USDC on Stellar | [`a9861821…`](https://stellar.expert/explorer/public/tx/a9861821fcf598662311868b7d00d285196f249561b499061fc94f2d44976920) | [`0xbe7bd60f…`](https://polygonscan.com/tx/0xbe7bd60fdc371c260b1d1418c14ab9ef2221d0fb73218b562e48595743313e9d), [`0x939806fb…`](https://polygonscan.com/tx/0x939806fb118a54cd16774bdf7b99ea26009fb00eac9a7bb7255d072940e533dc) |

The rate in was 12.01 BOB per USDC on the first order, and the rate out 11.95. The cash out is a bank transfer (ACH), not a QR payment to somebody else. That the 11.95 BOB arrived is the owner's word: no bank receipt of it is recorded.

The bank's receipts of the two cash-ins, with the payer's name and account number covered:

| First order, 29 BOB | Third order, 50 BOB |
|---|---|
| ![Bank receipt of 29 bolivianos to KOYWE, payer covered](evidence/cash-in-receipt.png) | ![Bank receipt of 50 bolivianos to KOYWE, payer covered](evidence/cash-in-receipt-2.png) |

## The path with one wallet

On 2027-01-01 (UTC) the owner used one wallet, [`GCT7…IM5E`](https://stellar.expert/explorer/public/account/GCT7D6S5VTFGEURS6ZYIO33YZRPQMA3LNWB4GEOHDFDXZGWTA4EPIM5E), from the app on mainnet, signed in through Pollar, with their own money. It is the wallet of the cash orders above. The record is [`evidence/mainnet-one-wallet.json`](evidence/mainnet-one-wallet.json).

| Time (UTC) | Step | Transaction |
|---|---|---|
| 02:52:46 | 29 BOB by QR became 2.414654 USDC | [`bb3109cf…`](https://stellar.expert/explorer/public/tx/bb3109cfbc245abd5edcb2a7cf93485f43c541c206457e7a24c898ff49b2638e) |
| 02:58:06 | 1 USDC became 11.95 BOB to a bank account: **before the loan** | [`097043cd…`](https://stellar.expert/explorer/public/tx/097043cdda452ddb527b61fe88a5ec634b42ab52b05c15f80980a86b3ba1714b) |
| 03:15:01 | 50 BOB by QR became 4.163197 USDC | [`a9861821…`](https://stellar.expert/explorer/public/tx/a9861821fcf598662311868b7d00d285196f249561b499061fc94f2d44976920) |
| 03:36:16 | Open the USTRY trustline | [`1f53b047…`](https://stellar.expert/explorer/public/tx/1f53b047aaf4c6299790aa367eb3deb6008f77fc7cc5c9783b9c7dbeb4a4a68a) |
| 03:36:31 | Buy 0.9210381 USTRY for 1 USDC on Stellar's exchange | [`36c36dcf…`](https://stellar.expert/explorer/public/tx/36c36dcfeb530b527ce121b3ef84ea56a8a1de356aebbeaa1310d2beb48ed530) |
| 03:37:41 | Lock the 0.9210381 USTRY in the vault | [`d9370c1c…`](https://stellar.expert/explorer/public/tx/d9370c1c3e880097023369db9a5fcc685db75e4123a5fcddffe369bb5fb98439) |
| 03:38:01 | Borrow 0.64 PTSI against it, without selling the bond | [`cf2f3a8d…`](https://stellar.expert/explorer/public/tx/cf2f3a8d43c20ed09a816ffd19fdf0d584cdf969296db03315d44ca02add2a03) |
| 03:38:21 | Swap the 0.64 PTSI for 0.6247911 USDC in the Soroswap pool | [`4c64faa8…`](https://stellar.expert/explorer/public/tx/4c64faa829e2e4221baf662e4ee225c9c8f82d5e47d3cc26917fc459a4180daa) |
| 03:44:31 | Send 0.6 USDC towards a bank account. **Not completed**: the USDC left the wallet, and the payout in bolivianos did not arrive | [`33ddab17…`](https://stellar.expert/explorer/public/tx/33ddab175d641c5b011ceaf652df4713d5f355bda5361c946006c3a9e4e2c3f1) |
| 04:40:31 | Send 1 USDC to a bank account: it became 11.94 BOB, order `cmyci7q5j03te0ilhdclkvcmz`, completed. **After the loan** | [`65ed5c48…`](https://stellar.expert/explorer/public/tx/65ed5c48f68a2e5f0082caa55e93b48fdd7f831919cc1bbfc62ca37eb14559d5) |
| 15:46:20 | Swap 0.7 USDC for 0.7110557 PTSI in the Soroswap pool, to pay back | [`3f103218…`](https://stellar.expert/explorer/public/tx/3f103218598aa36c3102bff5351b6834b50380c429d7622188c163903fca7e31) |
| 15:46:40 | Pay back the 0.64 PTSI, all of the debt | [`681885a8…`](https://stellar.expert/explorer/public/tx/681885a838fbbe29a088a43e8ed0f25090dd95a364954969bd52dc32bc029e55) |
| 15:47:10 | Unlock the 0.9210381 USTRY: back in the wallet, never sold | [`b332a27a…`](https://stellar.expert/explorer/public/tx/b332a27a768ea74678371cf8cbf59bf93faa373e9211f34f20baae223c4804b4) |

**This loan is closed:** the position holds nothing and owes nothing. The wallet has the 0.9210381 USTRY again, and 0.0710557 PTSI left over from the last swap. The first swap gave 2.38% under one for one, in a pool of about 30 and 30 that is the author's. Selling 0.64 PTSI and buying them back at the rates of the two swaps cost about 0.8%.

The order of 03:44 failed: the owner reports that the provider was down at the turn of the year, and the 0.6 USDC that left the wallet have not come back. The order of 04:40 completed, from the wallet that held the 0.6247911 USDC of the loan beside USDC bought with bolivianos. So **a cash-out made after the loan reached the bank's side of the order**: the order says completed, and that the bolivianos arrived is the owner's word.

## What this does not show

- **A bank's own record.** That the bolivianos of [the path with one wallet](#the-path-with-one-wallet) arrived is the order's state and the owner's word. The 0.6 USDC of the order that failed have not come back.
- **Selling the bond, from the app.** It has not been signed there.
- **The way out of the first loan.** It is not paid back and its 37 bonds are still locked. Only the small loan of [the path with one wallet](#the-path-with-one-wallet) was closed. Nothing was redeemed.
- **Two of three signatures and the brakes** (`pause`, exit-only): rehearsed [on testnet](evidence/mainnet-rehearsal.txt) only.
- **An audit.** There is none.
- **Safety from the issuer.** It can freeze USTRY and claw it back, and its terms exclude US persons ([what its papers say](mainnet.md#the-bond)).
- **A price that keeps itself.** The official value must be reported by hand about every 12 hours; without it the borrowing limit falls and then new dollars stop.
- **Use by others, or a market.** The money and the pool's liquidity are the author's.
