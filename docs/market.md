# The market: how much, what it earns, who adopts it

Tokenized US Treasury bonds in three rings: one bond, one network, every network. We measured the first two. The third is a figure from one public page. Every number between markers on this page is written by `pnpm readme:figures` from a file in [`evidence/`](evidence), and `pnpm market:assets` reads those of the rings again: rings 1 and 2 from Stellar mainnet, with some prices from public pages, and ring 3 from its page. Mainnet is only read: no key, nothing signed, nothing sent.

Potosí runs on testnet over a test bond, and on mainnet over USTRY, in small amounts bought with the author's own money on Stellar's exchange ([the run](mainnet-run.md)). None of the companies named here takes part in it, and no other of these bonds is in it.

| Ring | Dollars | Read on |
|---|---:|---|
| 1. USTRY, the bond whose value Potosí's testnet copies | <!-- figure:market-total -->$12.1 million<!-- /figure --> | <!-- figure:market-date -->30 December 2026<!-- /figure --> |
| 2. Tokenized US Treasury funds and notes on Stellar, <!-- figure:assets-count -->11<!-- /figure --> of them, USTRY included, whose address we could confirm | <!-- figure:assets-total -->$608.4 million<!-- /figure --> | <!-- figure:assets-date -->30 December 2026<!-- /figure --> |
| 3. The same kind of asset on every network, not measured by us | <!-- figure:networks-total -->$15.64 billion<!-- /figure --> | <!-- figure:networks-date -->29 December 2026<!-- /figure --> |

## Ring 1: USTRY

| | Dollars |
|---|---:|
| All USTRY on Stellar | <!-- figure:market-total-exact -->12,120,802<!-- /figure --> |
| In swap pools | <!-- figure:market-swap-exact -->1,149,521<!-- /figure --> |
| In lending pools | <!-- figure:market-lending-exact -->1,946<!-- /figure --> |
| In the largest single account | <!-- figure:market-largest-exact -->10,363,732<!-- /figure --> |
| In the second-largest account | <!-- figure:market-second-exact -->566,776<!-- /figure --> |
| In every other account together, <!-- figure:market-others-count -->280<!-- /figure --> of them | <!-- figure:market-others-exact -->35,627<!-- /figure --> |
| Anywhere else: other contracts and claimable balances | <!-- figure:market-elsewhere-exact -->3,196<!-- /figure --> |

**One account holds <!-- figure:market-largest-share -->86%<!-- /figure --> of it.** So the bonds that many separate people could bring to Potosí today are a small part of the total. Leave out that account, the pools and the other contracts, and <!-- figure:market-reachable -->$602,403<!-- /figure --> is left. Leave out the second-largest account too, and it is <!-- figure:market-small -->$35,627<!-- /figure -->. We do not know that any of it would come. `pnpm market:figure` reads only this ring, and asks for the balance of every account that can hold the bond.

### Selling instead

What selling USTRY would have brought on <!-- figure:selling-day -->Thursday, 31 December 2026<!-- /figure -->, on Stellar's own exchange and in Aquarius' pool, which holds most of the bonds that are in swap pools. It is measured against the official value, with one USDC taken as one dollar:

<!-- figure:selling-table -->

| Bonds sold at once | Dollars at the official value | USDC on Stellar's exchange | Lost | USDC in Aquarius' pool | Lost |
|---:|---:|---:|---:|---:|---:|
| 1,000 | 1,085.34 | 1,067.05 | 1.68% | 1,079.67 | 0.52% |
| 100,000 | 108,533.60 | 227.85 | 99.79% | 98,405.30 | 9.33% |
| 250,000 | 271,334.00 | 228.00 | 99.92% | 216,906.48 | 20.06% |
| 500,000 | 542,668.00 | 123.25 | 99.98% | 362,359.41 | 33.23% |

<!-- /figure -->

- **The larger the sale, the more of it is lost.** <!-- figure:selling-small-bonds -->1,000<!-- /figure --> bonds would have lost <!-- figure:selling-small-cost -->1.68%<!-- /figure --> on the exchange and <!-- figure:selling-small-pool-cost -->0.52%<!-- /figure --> in the pool; <!-- figure:selling-bonds -->100,000<!-- /figure --> would have lost <!-- figure:selling-cost -->99.79%<!-- /figure --> and <!-- figure:selling-pool-cost -->9.33%<!-- /figure -->.
- **On 31 December 2026 the exchange had almost no buyers.** The offers to buy near the official value were for about 200 bonds in all, and the next one paid 0.02 dollars for a bond. The pool still paid, and less for each bond the larger the sale.
- **Four days before it had them.** On Sunday, 27 December 2026, the exchange quoted 108,398 USDC for 100,000 USTRY, 0.09% under the official value, and 272,338 for 500,000, 49.80% under ([that record](evidence/market-selling-2026-12-27.json); the pool was not asked). We do not know why it changed, or for how long.
- **So selling is not a way out to count on for a large amount.** For a small one it is the first alternative to Potosí, also on a weekend, and for whoever does not want the bond back the better one.
- **The same lack of buyers reaches Potosí.** The designed way from PTSI to dollars is to exchange it for bonds and sell those, so a large loan spent that way pays the cost of a large sale. And whoever closes a loan is paid in bonds.
- **What it leaves out:** the way back. Somebody who wants the bond again pays the difference between buying and selling, and loses what the bond earned meanwhile. For the smallest amounts on the exchange that difference was about 0.05% on 27 December and about 0.8% on 31 December ([mainnet.md](mainnet.md#the-bond)).

`pnpm market:figure --selling` asks again and records the answers. They are quotes: nothing is sold.

### What a holder who needs dollars can do

| | What you get | What becomes of the bond |
|---|---|---|
| Sell it | For <!-- figure:selling-bonds -->100,000<!-- /figure --> USTRY at once, <!-- figure:selling-usdc -->227<!-- /figure --> USDC on Stellar's exchange or <!-- figure:selling-pool-usdc -->98,405<!-- /figure --> in Aquarius' pool, on <!-- figure:selling-day -->Thursday, 31 December 2026<!-- /figure -->; for <!-- figure:selling-most-bonds -->500,000<!-- /figure -->, <!-- figure:selling-most-usdc -->123<!-- /figure --> or <!-- figure:selling-most-pool-usdc -->362,359<!-- /figure -->. A sale of <!-- figure:selling-small-bonds -->1,000<!-- /figure --> lost <!-- figure:selling-small-pool-cost -->0.52%<!-- /figure --> in the pool ([every size, and four days before](#selling-instead)). The issuer says that it works [while there is enough liquidity](https://support.etherfuse.com/articles/7757063545-+how-on-chain-purchases-and-redemptions-work) | It is gone, and so is what it would have earned |
| Redeem it with the issuer | Bank money, [on business days](https://etherfuse.com/products/stablebonds). Approved customers can also do it at once, by [the report quoted below](#the-reasons-the-report-gives) | The same |
| Borrow in a lending pool | USDC that lenders put in, up to <!-- figure:terms-max -->~90%<!-- /figure --> of what the bonds are worth in the one that takes USTRY, with interest ([the two compared](#the-lending-market-that-exists)) | It comes back when you repay. The loan can be closed when the bonds are worth under <!-- figure:terms-liquidates -->111%<!-- /figure --> of the debt |
| Potosí, on testnet | PTSI, up to <!-- figure:limit-fresh -->90%<!-- /figure --> of what the bonds are worth, with no interest and no lender to put dollars in first. The vault exchanges PTSI for bonds, less <!-- figure:fee-redeem -->0.10%<!-- /figure -->; in a market, after the pool's own fee too, that brings its price back to about <!-- figure:ptsi-floor -->0.996<!-- /figure --> dollars, with a bond counted at its official value and not at what it sells for ([why](markets.md#why-the-price-returns-to-1)) | It keeps earning and comes back when you repay. The loan can be closed when the debt is above <!-- figure:close-line -->92%<!-- /figure --> of the bonds, a day after somebody reports it |

### The lending market that exists

One lending market took USTRY as collateral when the report quoted [below](#why-now) was written. Its row there, beside Potosí:

| | <!-- figure:terms-lender -->Templar<!-- /figure -->, from the report | Potosí, on testnet |
|---|---|---|
| Whose dollars | Lenders', <!-- figure:terms-supplied -->$100K<!-- /figure --> supplied | Nobody's: the vault issues PTSI |
| Dollars taken out | <!-- figure:terms-borrowed -->$223<!-- /figure --> | Test money only |
| Most that can be taken out | <!-- figure:terms-max -->~90%<!-- /figure --> of the collateral, implied by the next row | <!-- figure:limit-fresh -->90%<!-- /figure -->, falling to <!-- figure:limit-aged -->80%<!-- /figure --> as the official price ages |
| When a loan can be closed | When the collateral is under <!-- figure:terms-liquidates -->111%<!-- /figure --> of the debt | When the debt is above <!-- figure:close-line -->92%<!-- /figure --> of the collateral, and still is a day after a report |
| Cost while the loan is open | What the market charges its borrowers, which the report does not give | No interest |
| What the borrower gets | USDC, which is accepted widely | PTSI, which [nobody buys yet](#hard-questions) |
| Where the bonds are | Bridged to another network, where the market runs | In a contract on Stellar |

So the limit is about the same, and what the borrower receives there is better today. What differs is that Potosí needs no lender and charges no interest. Which price that market believes, and how it treats an old one, we did not check.

## What already exists

Products that do a part of what Potosí does. Each page was opened and read on 1 January 2027, and what it does not say is not said here. We tried none of them.

| What | What it does | Where we read it |
|---|---|---|
| USST, by STBL | A dollar issued against tokenized Treasuries, on Stellar since 1 July 2026 and starting with USDY. It is aimed at institutions that hold such assets and want dollars without giving up the yield. The pages read give no interest or price for issuing it | [STBL's networks, Stellar among them](https://docs.stbl.com/docs/introduction/supported-blockchains); [GNcrypto](https://www.gncrypto.news/news/stbl-launches-usst-on-stellar-rwa-liquidity/) and [Bitcoin.com News](https://news.bitcoin.com/stbl-launches-usst-stablecoin-on-stellar-as-institutions-chase-real-world-asset-liquidity/), both of 1 July 2026 |
| Blend and Templar | Lending on Stellar with dollars that lenders supply. In October 2026 Templar was the one with live borrowing against tokenized assets, USTRY among them, and two Blend pools held a few CETES, the Mexican ones. In Blend a borrower pays interest to the lenders; what Templar charges, the report does not give | [RedStone's report](https://redstone.finance/research/next-phase-rwa-stellar-2026/), figures of 16 October 2026; [Blend's documentation](https://docs.blend.capital/users/lending-borrowing/lending), without a date; [the two compared](#the-lending-market-that-exists) |
| Binance Pay Later | Credit in USDC to spend, against bitcoin, ether or BNB, for up to half of their value and at most 1,000 USDC each. It started in Argentina and Mexico. No interest until the first of the next month; when overdue, <!-- figure:pay-later-interest -->0.1%<!-- /figure --> a day, compounded, after one day of grace | [Binance's announcement](https://www.binance.com/en-AE/support/announcement/detail/5f041987d1ca4252a3c59ad27eff3e28), 16 November 2026; its pages on [repaying](https://www.binance.com/en/support/faq/detail/2c9cddf8e54e4d9fb9417f601f9d5e95) and on [the collateral](https://www.binance.com/en/support/faq/detail/ab23120aab964d7e94ff23019e05db8f) |
| Lemon | In Argentina, a credit card in pesos with bitcoin as the guarantee: 0.01 bitcoin for a first limit of one million pesos. The articles do not give its interest | [Cointelegraph](https://cointelegraph.com/news/bitcoin-backed-credit-card-argentina-lemon), 15 January 2026; [La Nación](https://www.lanacion.com.ar/economia/IA/sin-bancos-ni-historial-crediticio-lemon-lanzo-una-tarjeta-inedita-en-la-argentina-nid14012026/), 16 January 2026 |

**What Potosí joins** is a Treasury bond as the collateral, dollars issued against it with no lender and no interest, and local money at both ends, in one app for a person. That is a statement about these four, not about every product there is. On mainnet only the author has used it ([the run](mainnet-run.md)).

## Ring 2: the same network

Read on <!-- figure:assets-date -->30 December 2026<!-- /figure -->. <!-- figure:assets-count -->11<!-- /figure --> assets add up to **$<!-- figure:assets-total-exact -->608,356,323<!-- /figure -->**, and lending pools hold <!-- figure:assets-lending -->$1,953<!-- /figure --> of it. <!-- figure:assets-left-out-count -->5<!-- /figure --> more tokens were seen and [not counted](#not-confirmed-and-not-counted): <!-- figure:assets-left-out -->BENJI, gBENJI, sgBENJI, grBENJI and SWEEP<!-- /figure -->. <!-- figure:networks-name -->RWA.xyz<!-- /figure -->, with its own list, gives <!-- figure:networks-stellar -->$1.76 billion<!-- /figure --> for the network. By what the vault, as it is written today, could do with them:

| | Dollars |
|---|---:|
| The vault can hold it as it is | <!-- figure:assets-as-is -->$557.3 million<!-- /figure --> |
| The issuer must approve the vault's address first | <!-- figure:assets-approval -->$7.8 million<!-- /figure --> |
| Not possible | <!-- figure:assets-not-possible -->$43.3 million<!-- /figure --> |

<!-- figure:assets-table -->

| Asset | Dollars on Stellar | Approval required | Can freeze | Can take back | Price a contract can read | In lending pools | Could the vault hold it? |
|---|---:|---|---|---|---|---:|---|
| [USDY](https://stellar.expert/explorer/public/asset/USDY-GAJMPX5NBOG6TQFPQGRABJEEB2YE7RFRLUKJDZAZGAD5GFX4J7TADAZ6), Ondo US Dollar Yield | 545,188,083 | no | yes | yes | RedStone, 1.1585 | 7 | **The vault can hold it as it is**: a Stellar asset that anybody can hold, with the functions the vault calls |
| [USTBL](https://stellar.expert/explorer/public/contract/CARUUX2FZNPH6DGJOEUFSIUQWYHNL5AVDV7PMVSHWL7OBYIBFC76F4TO), Spiko T-Bills Dollar | 38,171,223 | yes | yes | yes | no | 0 | **Not possible**: it has 5 decimals and the vault takes 7; its contract has no `transfer_from` or `authorized` |
| [USTRY](https://stellar.expert/explorer/public/asset/USTRY-GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC), Etherfuse USTRY | 12,120,802 | no | yes | yes | RedStone, 1.0852; Reflector, 1.0837 (market) | 1,946 | **The vault can hold it as it is**: a Stellar asset that anybody can hold, with the functions the vault calls |
| [deJTRSY](https://stellar.expert/explorer/public/contract/CBI7UCH5KGSVQRO5H4SUCZUTZABCITZLRHQQZTWL2TK4RZ72TAR6IHRV), Wrapped JTRSY (not in the total) | 7,910,782 | no | yes | no | RedStone, 1.0460 | 23 | **Not possible**: it has 18 decimals and the vault takes 7; its contract has no `authorized` |
| [JTRSY](https://stellar.expert/explorer/public/contract/CBHOEKLWTB6HR2A3IXHIIMQG5FOXWXS6EG4Q5YJDRPMXPCX7M24CYR2O), Janus Henderson Anemoy Treasury Fund | 5,116,083 | yes | yes | yes | no | 0 | **Not possible**: it has 18 decimals and the vault takes 7; its contract has no `authorized` |
| [FLTT](https://stellar.expert/explorer/public/asset/FLTT-GBTZKH3RNKW46XEZNCGZEBAGJISKDZKQXKSQ2N5G5SFX36TLWKKR6QJ6), WisdomTree Floating Rate Treasury Digital Fund | 1,854,242 | yes | yes | yes | no | 0 | **The issuer must approve the vault's address first**: the issuer approves every holder, and the vault would be one |
| [WTGX](https://stellar.expert/explorer/public/asset/WTGX-GDMBNMFJ3TRFLASJ6UGETFME3PJPNKPU24C7KFDBEBPQFG2CI6UC3JG6), WisdomTree Government Money Market Digital Fund | 1,401,947 | yes | yes | yes | no | 0 | **The issuer must approve the vault's address first**: the issuer approves every holder, and the vault would be one |
| [WTSY](https://stellar.expert/explorer/public/asset/WTSY-GB3ZUC7FGDEEBXY3BDEJWMPNGBFA66YRI4QQT6PBO3ZT6F33S7RL36VF), WisdomTree Short-Term Treasury Digital Fund | 999,648 | yes | yes | yes | no | 0 | **The issuer must approve the vault's address first**: the issuer approves every holder, and the vault would be one |
| [WTTS](https://stellar.expert/explorer/public/asset/WTTS-GBBV5CF7UPA2PYRPA632URLB55BWML7X4H33ZRCDWMTULOXDGPHJR5VI), WisdomTree 3-7 Year Treasury Digital Fund | 955,835 | yes | yes | yes | no | 0 | **The issuer must approve the vault's address first**: the issuer approves every holder, and the vault would be one |
| [TIPS](https://stellar.expert/explorer/public/asset/TIPS-GAJ4KSYLVBJKQ4UBPKJJXPYWVIRZWVTIYRMHBXTHGCDS4XJXXYEUALVD), WisdomTree TIPS Digital Fund | 912,058 | yes | yes | yes | no | 0 | **The issuer must approve the vault's address first**: the issuer approves every holder, and the vault would be one |
| [WTST](https://stellar.expert/explorer/public/asset/WTST-GDEBI5X7J4IDXCSVV3KPFZIHQRCBVF3DAZMS5H7KYOBK45T6XYGDE77P), WisdomTree 7-10 Year Treasury Digital Fund | 901,759 | yes | yes | yes | no | 0 | **The issuer must approve the vault's address first**: the issuer approves every holder, and the vault would be one |
| [WTLG](https://stellar.expert/explorer/public/asset/WTLG-GAK7PE7DD4ZRJQN3VBCQFBKFV53JGUM2SQATQAKLFK6MVONPGNYK34XH), WisdomTree Long Term Treasury Digital Fund | 734,643 | yes | yes | yes | no | 0 | **The issuer must approve the vault's address first**: the issuer approves every holder, and the vault would be one |

<!-- /figure -->

- **The verdict is about the token's code, not about permission.** Who may own each one, and whether a contract may hold it for others, is in its issuer's terms. We read those of USTRY only ([mainnet.md](mainnet.md#the-bond)).
- **Holding is not enough to lend.** The price contract also wants an official value that somebody reports and two market readings that agree with it ([price.md](price.md)). USTRY has two feeds on Stellar. USDY has one, so it needs the rules of the next point.
- **With one feed, for less.** The price contract has [rules for a bond that one feed quotes](parameters.md#a-bond-with-one-price-feed), up to <!-- figure:limit-one-feed -->70%<!-- /figure -->. They are on testnet since 2026-12-31 ([release.md](release.md#the-second-deployment)), where no bond of the app uses them. With them the rules could lend against <!-- figure:assets-lendable -->$557.3 million<!-- /figure --> of these bonds: <!-- figure:assets-two-feeds -->$12.1 million<!-- /figure --> with two feeds and <!-- figure:assets-one-feed -->$545.2 million<!-- /figure --> with one. `pnpm market:assets --check` reads them all again and compares. It is a size, not a promise: each bond needs a vault of its own and somebody who reports its official value. USDY's one feed is RedStone's, the one that gives USTRY's official value, and not a market price: beside a value reported by another way it catches a false report, and it does not show a fall that the issuer has not published.
- **USDY** is the largest. Its issuer's file on Stellar describes it as a yield-bearing bank deposit product; it is listed here because public registries count it among tokenized Treasuries.
- **deJTRSY** is a wrapped JTRSY. It is in the table and not in the total, because the shares it wraps may be counted already.

### Not confirmed, and not counted

An asset is counted only when a page of its own issuer, or of the company that runs it, gives the address. Anybody can issue a token with a famous name. These were seen on the network and are in no total:

<!-- figure:assets-unconfirmed -->

| Token | Company | Tokens seen | Why it is not confirmed | Page tried |
|---|---|---:|---|---|
| [BENJI](https://stellar.expert/explorer/public/asset/BENJI-GBHNGLLIE3KWGKCHIKMHJ5HVZHYIK7WTBE4QF5PLAKL4CJGSEU7HZIW5) | Franklin Templeton | 1,045,994,061 | the account names www.franklintempleton.com as its home, but that site refused our automated read (HTTP 403), so its own page was not seen | <https://www.franklintempleton.com/.well-known/stellar.toml>, 27 December 2026 |
| [gBENJI](https://stellar.expert/explorer/public/asset/gBENJI-GD5J73EKK5IYL5XS3FBTHHX7CZIYRP7QXDL57XFWGC2WVYWT326OBXRP) | Franklin Templeton | 51,612,891 | the account names www.franklintempleton.com as its home, but that site refused our automated read (HTTP 403), so its own page was not seen | <https://www.franklintempleton.com/.well-known/stellar.toml>, 27 December 2026 |
| [sgBENJI](https://stellar.expert/explorer/public/asset/sgBENJI-GAGICV3VBJSKKH5H5MQQIUTUP462YVHC23KUHZY6FJERRJFBDIVZBM5C) | Franklin Templeton | 33,742,166 | the account names www.franklintempleton.com as its home, but that site refused our automated read (HTTP 403), so its own page was not seen | <https://www.franklintempleton.com/.well-known/stellar.toml>, 27 December 2026 |
| [grBENJI](https://stellar.expert/explorer/public/asset/grBENJI-GA3ZBL3LBRKOF7CZ6MCA7JLPHWQCGYCCGKH4GVWNEDZOXW4IPXFGN2FQ) | Franklin Templeton | 2,084,629 | the account names www.franklintempleton.com as its home, but that site refused our automated read (HTTP 403), so its own page was not seen | <https://www.franklintempleton.com/.well-known/stellar.toml>, 27 December 2026 |
| [SWEEP](https://stellar.expert/explorer/public/contract/CB6PIAMD6VPZEI7CMS4PMN6RL5LBTRNAO2ICB7SFXATKKIETOWFZILW3) | Galaxy and State Street | 73,848,181 | the fund's own page gives no Stellar address | <https://am.galaxy.com/galaxy-state-street-sweep-fund/>, 27 December 2026 |

<!-- /figure -->

Together they may be larger than everything counted above. Opening the page tried in a browser and finding the address there is enough to move one into `ASSETS`, in `scripts/lib/market-assets.ts`.

## Ring 3: every network

<!-- figure:networks-source -->[RWA.xyz](https://app.rwa.xyz/treasuries.md)<!-- /figure --> says: <!-- figure:networks-text -->"Total Value (distributed assets) was $15.64B on 2026-12-29."<!-- /figure --> We did not measure it. The page was read by the same command, and the sentence is stored in [`evidence/market-assets.json`](evidence/market-assets.json). It may count some assets that ring 2 leaves out.

**Potosí does not bring bonds from other networks.** An issuer mints its bond on each network it chooses, so ring 3 becomes reachable only where an issuer comes to Stellar, or where the contracts are written again for another network. What crosses networks is the dollars ([cctp.md](cctp.md)), and today those are USDC, not PTSI.

## Sold and bought back

Somebody who sells a bond for dollars and buys it back days later may have needed dollars for a while, which is what Potosí is for. So we counted them on Stellar mainnet, from <!-- figure:market-trips-from -->31 December 2025<!-- /figure --> to <!-- figure:market-trips-to -->31 December 2026<!-- /figure --> (ledgers <!-- figure:market-trips-ledgers -->60,544,914 to 66,277,319<!-- /figure -->), for every asset of ring 2 that the vault could hold.

**It is almost nothing, and it is no evidence of demand:** of the <!-- figure:market-trips-sellers -->247<!-- /figure --> accounts that sold for dollars among those we read, <!-- figure:market-trips-accounts -->2<!-- /figure --> bought back within 30 days, <!-- figure:market-trips-times -->2<!-- /figure --> times and for <!-- figure:market-trips-dollars -->$32.13<!-- /figure --> in all. It cost them <!-- figure:market-trips-cost -->$0.05<!-- /figure -->, <!-- figure:market-trips-bps -->16.2 bps<!-- /figure -->.

<!-- figure:market-trips-table -->

| Asset | Bought back within | Accounts | Times | Bonds | Dollars | Cost of the way there and back | Cost in bps | Times that ended with a gain | Most by one account |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| USDY | 1 day | 0 | 0 | 0 | $0.00 | $0.00 | none | 0 | $0.00 |
| USDY | 7 days | 0 | 0 | 0 | $0.00 | $0.00 | none | 0 | $0.00 |
| USDY | 30 days | 0 | 0 | 0 | $0.00 | $0.00 | none | 0 | $0.00 |
| USTRY | 1 day | 1 | 1 | 18 | $19.50 | $0.01 | 5.2 bps | 0 | $19.50 |
| USTRY | 7 days | 1 | 1 | 18 | $19.50 | $0.01 | 5.2 bps | 0 | $19.50 |
| USTRY | 30 days | 2 | 2 | 30 | $32.13 | $0.05 | 16.2 bps | 0 | $19.50 |

<!-- /figure -->

A row includes the ones above it for the same asset. The cost is what the bonds cost to buy back, less what they were sold for, plus the network's fees. It includes what the bond earned meanwhile, because the holder missed it. It is what those few bonds cost on the days they were traded, and says nothing of [a large sale today](#selling-instead).

**What counts:**

- **A sale** takes the bond from an account and gives USDC in the same operation: an order on Stellar's exchange, a payment that starts in the bond and ends in USDC by any route, or a call to a contract, such as a swap pool. A purchase is the opposite. One USDC is taken as one dollar.
- **One order** is every fill of an account on the same side with at most an hour between one and the next. Sales under $10 are left out.
- **Bought back** means that later purchases by the same account returned at least half of the bonds, between one hour and 30 days after the sale. Each purchase is set against the newest sale that is not back yet. Only the bonds that came back are in the table.

**Who is left out**, by rules written before we saw a result: the issuer's account; accounts with more than 52 orders of the bond in the year, about one a week; accounts that made an arbitrage payment, which leaves in one asset and comes back in the same one; and accounts with 400 or more payments and contract calls in the year, or with a history that Horizon cannot search in time. Two limits are there to save time, and we set them during the read. The 400 were 1,000 at first, and changed before there was any result. The other came after a first count of the trades: an account that cannot hold the bond any more was read only if its trades show a sale that came back.

<!-- figure:market-trips-read -->

| Asset | Trades against USDC | Accounts seen | Too many orders | Gone, with no return | Too many payments | Arbitrage | Read | Of them sold | Sales | Dollars |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| USDY | 124,984 | 8,604 | 103 | 5,011 | 1,089 | 4 | 2,397 | 220 | 244 | $33,519 |
| USTRY | 515,585 | 2,287 | 120 | 963 | 424 | 0 | 780 | 27 | 34 | $12,200 |

<!-- /figure -->

Not counted either: <!-- figure:market-trips-soon -->16<!-- /figure --> sales that came back within the hour, and <!-- figure:market-trips-quoting -->0<!-- /figure --> where both sides were offers left waiting, as a market maker's are.

**What it does not show:**

- **Why.** Nobody says on the chain that they needed dollars. Somebody who expected a lower price looks the same, and so does a slow bot or a market maker with few orders.
- **One person with two accounts**, or somebody who sold here and bought elsewhere. An account may also be a company's.
- **Accounts left out for their many payments.** The trades of <!-- figure:market-trips-busy -->26 accounts<!-- /figure --> among them show a sale that came back, for <!-- figure:market-trips-busy-dollars -->$8,528<!-- /figure --> in all. We did not look further: they may be programs. With them the figure would be larger, and still small.
- **Sales for anything but USDC**, such as XLM or another dollar.
- **Accounts that cannot hold the bond any more** and sold it or bought it back through a contract or another asset. They are under Gone in the table above, and the sales of those accounts are not in its last columns.
- **The assets that nothing trades:** <!-- figure:market-trips-untraded -->FLTT, WTGX, WTSY, WTTS, TIPS, WTST and WTLG<!-- /figure -->. No offer, no pool and no contract holds them, so no account of theirs was read.

**With the issuer** the chain shows less: the bonds that go to its account and come from it, and not the dollars, which may be in a bank. So this has no cost and is in no total. Bonds that come back can also be a dividend paid in bonds or a transfer of another kind.

<!-- figure:market-trips-issuer -->

| Asset | Accounts that sent bonds to the issuer | Of them, received bonds again within 30 days |
|---|---:|---:|
| USDY | 0 | 0 |
| USTRY | 2 | 0 |
| FLTT | 60 | 5 |
| WTGX | 271 | 31 |
| WTSY | 20 | 1 |
| WTTS | 10 | 0 |
| TIPS | 12 | 0 |
| WTST | 7 | 0 |
| WTLG | 11 | 0 |

<!-- /figure -->

`pnpm market:round-trips --update` reads it all again, which takes hours, and records it in [`evidence/market-round-trips.json`](evidence/market-round-trips.json) with every order of the accounts that bought back. `--offline` works the results out again from that record, and `--check` also looks its operations up on mainnet.

## What is not built

One vault holds one bond, and PTSI accepts one vault for ever. So today ring 2 is a list of bonds that could each have **its own** vault and **its own** dollar, not one market. A single dollar backed by several bonds needs a new release of the contracts. [Several bonds, one dollar](several-bonds.md) is its design, on one page. Nothing of it is written or deployed.

## What it earns

Potosí charges **no interest**. Locking bonds, taking dollars, repaying and unlocking pay no fee to the vault. That is not the whole cost for the holder: PTSI still has to become dollars that somebody accepts. The designed way is to exchange it for bonds, less <!-- figure:fee-redeem -->0.10%<!-- /figure -->, and sell those bonds, which on <!-- figure:selling-day -->Thursday, 31 December 2026<!-- /figure --> would have lost at least <!-- figure:selling-small-pool-cost -->0.52%<!-- /figure --> for <!-- figure:selling-small-bonds -->1,000<!-- /figure --> of them and <!-- figure:selling-pool-cost -->9.33%<!-- /figure --> for <!-- figure:selling-bonds -->100,000<!-- /figure --> ([at once, in the better of two places](#selling-instead)). In a pool, that same exchange stops lifting the price of PTSI at about <!-- figure:ptsi-floor -->0.996<!-- /figure --> ([why](markets.md#why-the-price-returns-to-1)).

It has two fees, read from the vault on testnet:

- <!-- figure:fee-sell -->0.20%<!-- /figure --> when somebody sells bonds to the vault for PTSI;
- <!-- figure:fee-redeem -->0.10%<!-- /figure --> when somebody exchanges PTSI for bonds.

An example, for <!-- figure:earn-example -->$1,000,000<!-- /figure --> of bonds set aside for a year. Three assumptions, none of them measured:

1. <!-- figure:earn-percent -->80%<!-- /figure --> of their value is taken as dollars: <!-- figure:earn-borrowed -->$800,000<!-- /figure -->.
2. In one turn, that many PTSI are exchanged for bonds once, and bonds worth the same are sold to the vault once.
3. The price of the bond does not change.

<!-- figure:earn-turns -->

| Turns a year | Sale fees | Redemption fees | Together |
|---:|---:|---:|---:|
| 0 | $0 | $0 | $0 |
| 1 | $1,600 | $800 | $2,400 |
| 4 | $6,400 | $3,200 | $9,600 |

<!-- /figure -->

The first line is a loan that is opened and paid back: it earns nothing. One turn a year is <!-- figure:earn-once -->$2,400<!-- /figure -->.

The same arithmetic on the rings, for one turn a year. It is a size, not a forecast: nobody has said that they would use it. The first two lines are the part of ring 1 that is not in one hand or in a contract. The lines of ring 2 are further from today: <!-- figure:assets-largest-share -->98%<!-- /figure --> of what the vault can hold as it is is <!-- figure:assets-largest -->USDY<!-- /figure -->, and with one price feed [nobody could get dollars against it](#ring-2-the-same-network) on the contracts testnet runs.

<!-- figure:earn-rings -->

| Bonds | Dollars of bonds | One turn a year, 100% of them set aside | One turn a year, 1% of them set aside |
|---|---:|---:|---:|
| Ring 1 without its two largest accounts, pools and contracts | $35,627 | $85 | $0 |
| Ring 1 without its largest account, pools and contracts | $602,403 | $1,444 | $13 |
| Ring 1: USTRY, all of it | $12,120,802 | $29,089 | $289 |
| Ring 2, only what the vault can hold as it is | $557,308,885 | $1,337,541 | $13,374 |
| Ring 2, all of it | $608,356,323 | $1,460,055 | $14,599 |

<!-- /figure -->

**Where the fees go.** They stay in the vault. The sale fee is PTSI that is never issued, and the redemption fee is bonds that stay in the reserve, where they pay for losses first ([freeze.md](freeze.md)). No function pays them to anybody, the admin included. Paying a company out of them needs a new release.

**What a business would need and is not here.** An estimate of what it costs to run, the size at which the fees would pay for it, a first customer and a way to reach the next ones. We have none of the four.

## Who adopts it

**Somebody who holds the bond.** They choose an amount and press once: the app locks the bonds and pays with dollars issued against them. No sale, and the bonds keep their yield. Each step is a transaction that they sign.

**A wallet or a savings app.** One button, *Spend without selling*, next to the balance. This is all of it:

<!-- figure:snippet -->

```tsx
import { useState } from "react";
import type { PotosiClient } from "@/lib/potosi";

type Props = { client: PotosiClient; to: string; bonds: bigint; dollars: bigint };

/** Locks the holder's bonds and pays with dollars issued against them. */
export function SpendWithoutSelling({ client, to, bonds, dollars }: Props) {
  const [paid, setPaid] = useState("");
  async function spend() {
    await client.deposit(client.signer, bonds);
    const { hash } = await client.pay(client.signer, to, dollars);
    setPaid(hash);
  }
  return <button onClick={spend}>{paid ? `Paid: ${paid}` : "Spend without selling"}</button>;
}
```

<!-- /figure -->

It is [`examples/spend-without-selling.tsx`](../examples/spend-without-selling.tsx). `pnpm test` runs it against the simulated client, and `pnpm test:snippet` sends its two transactions to testnet from a new account ([one such payment](https://stellar.expert/explorer/testnet/tx/943fbe6083b1388efbdeeff1ff4ab3dfc5bf6affb198e9d48b2ca0f934cb210e), 27 December 2026). The client is the app's own ([`lib/potosi`](../lib/potosi)).

**It is not on the npm registry yet.** `pnpm client:pack` builds it into a tarball that installs as `@aleregex/potosi-client`, and a wallet that installs it imports from that name where the button above has `@/lib/potosi`, and gives the client its own way to sign ([the package's page](../scripts/client-package/README.md)). `pnpm client:check` installs the tarball in an empty project, type-checks the button against it and runs a whole loan on the simulation; with `--testnet` it also reads the deployed vault. Who builds on it: [evidence/builders.json](evidence/builders.json), a list that is empty until somebody does ([what an entry shows](evidence.md#builders)).

**An issuer.** Nothing changes in the token. What the vault asks of it:

- 7 decimals, and the functions `balance`, `transfer`, `transfer_from` and `authorized`. Every asset issued the usual way on Stellar has them.
- If holders need approval, approval for one more address, the vault's.
- An official value that somebody reports, and two market readings on chain. One is enough in the source, [for less](parameters.md#a-bond-with-one-price-feed), and not yet on testnet.

The issuer keeps every power it has: it can freeze the vault or a holder, and take bonds back ([freeze.md](freeze.md)).

## Why now

- **It went wrong this year.** On 22 February 2026 one trade pushed the market price of USTRY about 100 times up, and a lending pool on Stellar lent against that price. The three loans found on chain add up to <!-- figure:february-lent -->$10,871,337<!-- /figure -->, over bonds worth <!-- figure:february-worth -->$162,034<!-- /figure -->. Articles report other figures, <!-- figure:february-reported-high -->$10.97 million<!-- /figure --> and <!-- figure:february-reported-low -->$10.2 million<!-- /figure -->, which we could not reproduce. Replayed on Potosí's rules, the same requests get nothing ([february.md](february.md), [`evidence/february-2026.json`](evidence/february-2026.json)).
- **Almost none of it is working.** <!-- figure:quote-working-share -->"About 0.1% of Stellar's $3.56B in RWAs is working as collateral."<!-- /figure --> (<!-- figure:quote-working-share-source -->[RedStone Research, "Next Phase for RWAs on Stellar: Putting $3.5 Billion to Work"](https://redstone.finance/research/next-phase-rwa-stellar-2026/), figures as of 16 October 2026, read on 27 December 2026<!-- /figure -->.) RedStone sells price feeds. Its count covers every tokenized asset, not only Treasuries, and only loans. Counting every use in contracts, the same report says: <!-- figure:quote-all-defi -->"Counting every DeFi contract that holds an RWA gives about $14M, or 0.4%: $4.2M as lending collateral, about $8.7M as DEX liquidity (mostly Aquarius pools) and $1.5M of deJTRSY in a Spectra yield-tokenization contract."<!-- /figure --> Of USTRY, swap pools held <!-- figure:market-swap-share -->9%<!-- /figure --> ([ring 1](#ring-1-ustry)).
- **The network's foundation names it as the next step.** <!-- figure:quote-next-step -->"The next step is putting these assets to work: a tokenized fund share posted as collateral, financed in repo, or spent in a payment."<!-- /figure --> (<!-- figure:quote-next-step-source -->[Stellar Development Foundation, "2026 on Stellar: The year money moved and institutional adoption scaled"](https://stellar.org/blog/foundation-news/stellar-2026-year-in-review), figures as of 21 December 2026, read on 27 December 2026<!-- /figure -->.) It speaks of the network in general, not of Potosí.

## Hard questions

| Question | Short answer | More |
|---|---|---|
| Why not just sell the bond? | For a small amount that is often better: <!-- figure:selling-small-bonds -->1,000<!-- /figure --> bonds would have lost <!-- figure:selling-small-pool-cost -->0.52%<!-- /figure --> on <!-- figure:selling-day -->Thursday, 31 December 2026<!-- /figure -->, in the better of the two places we asked. For <!-- figure:selling-bonds -->100,000<!-- /figure --> it was <!-- figure:selling-pool-cost -->9.33%<!-- /figure --> there, and <!-- figure:selling-cost -->99.79%<!-- /figure --> on Stellar's exchange, where almost nobody was buying; [four days before](#selling-instead) it was 0.09% on the exchange. Selling suits whoever does not want the bond back. Potosí is for spending on a day when the issuer is closed, or for a few weeks, and keeping the bond and its yield | [Selling instead](#selling-instead), [vault.md](vault.md) |
| Lending against this bond already exists. Why is almost none used? | We measured that it is so, not why. The report gives reasons, and [some hold for Potosí too](#the-reasons-the-report-gives). **Demand may simply be weak**: the dollars to borrow were there and almost nobody took them ([the evidence against us](#the-evidence-against-us)). What differs here is that no lender has to deposit dollars first, there is no interest, and a pushed market price does not raise what can be borrowed. Nothing shows yet that this is enough | [The two compared](#the-lending-market-that-exists), [ring 1](#ring-1-ustry), [february.md](february.md) |
| What if the issuer freezes the vault? | No bonds leave until it is unfrozen. Debts can still be repaid. It is a risk that code cannot remove | [freeze.md](freeze.md), [security.md](security.md#whose-freeze-counts) |
| Who buys the dollars? | Today nobody: PTSI has only a test pool that we filled. The reason to accept it is that anybody can exchange it for bonds at the official value less <!-- figure:fee-redeem -->0.10%<!-- /figure -->. Dollars come only from selling those bonds, [which loses more the larger the sale](#selling-instead). That stops when the reserve is empty and no loan is above 80% | [markets.md](markets.md#why-the-price-returns-to-1), [vault.md](vault.md#redeeming-from-a-position) |
| Who may hold the bond? | Whoever its issuer allows. USTRY's terms exclude US persons. Whether a contract may hold it for several people is a question for the issuer and a lawyer, and it is open | [mainnet.md](mainnet.md#the-bond) |

### The reasons the report gives

- **The issuer's controls.** <!-- figure:quote-controls -->"But a lending market only works if anyone can seize and sell collateral, and those controls prevent exactly that."<!-- /figure --> It means the approval of holders, the freeze and the power to take bonds back. **The bonds Potosí would hold have the last two**, so this reason holds here as well: a frozen vault pays out no bonds ([freeze.md](freeze.md)). USTRY needs no approval.
- **Few ways out.** <!-- figure:quote-few-exits -->"83% of RWA value has no onchain market at all."<!-- /figure --> Of USTRY the report says: <!-- figure:quote-good-exit -->"Etherfuse is the only issuer here whose tokens a liquidator can turn into USDC in seconds at close to par, onchain or through instant redemption."<!-- /figure --> The report is from October. [Our quotes](#selling-instead) agree with it for a small sale. On <!-- figure:selling-day -->Thursday, 31 December 2026<!-- /figure --> they did not for a large one: <!-- figure:selling-bonds -->100,000<!-- /figure --> bonds sold at once would have lost <!-- figure:selling-pool-cost -->9.33%<!-- /figure --> in the better of two places. Redeeming with the issuer does not need a buyer, and for its approved customers it is a strong alternative to Potosí. We did not try it.

### The evidence against us

The report quoted above for what is not working has more sentences that a reader should have:

- <!-- figure:quote-lending-empty -->"The USTRY and CETES markets each have $100K of USDC supplied but almost no use: $223 and $34 borrowed, against about $380 of USTRY and $80 of CETES posted as collateral."<!-- /figure --> Lenders had put in the dollars, and borrowers did not come. Nor had they before: <!-- figure:quote-never-more -->"Templar opened its USTRY and CETES markets on March 27 and seeded each with $100K of USDC, but neither has ever held more than about $1K of collateral."<!-- /figure -->
- <!-- figure:quote-other-borrowers -->"Both deJAAA markets are close to fully borrowed, which suggests a looped carry trade on the AAA CLO fund (CLOs, or collateralized loan obligations, are pools of corporate loans cut into rated tranches) rather than broad borrowing demand."<!-- /figure --> So borrowers do come for another asset in the same place, for a trade that a bond like USTRY may not offer. An empty market for USTRY is not explained by the place alone.
- <!-- figure:quote-holders-usdy -->"One address holds 76% of USDY, and the median USDY holder has $7."<!-- /figure --> USDY is the largest asset of ring 2, so most of that ring may be in one pair of hands, as ring 1 is. The report adds a caution about its large holders: <!-- figure:quote-infrastructure -->"Again, when considering these figures, one has to account for the fact that they likely include infrastructure wallets."<!-- /figure --> The same may be true of the largest account of USTRY.

All of these are from <!-- figure:quote-lending-empty-source -->[RedStone Research, "Next Phase for RWAs on Stellar: Putting $3.5 Billion to Work"](https://redstone.finance/research/next-phase-rwa-stellar-2026/), figures as of 16 October 2026, read on 27 December 2026<!-- /figure -->. We did not measure them again.

## How it is measured

- **Dollars of a Stellar asset**: what Horizon reports for it, for example [USTRY](https://horizon.stellar.org/assets?asset_code=USTRY&asset_issuer=GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC). Accounts, contracts, liquidity pools and claimable balances are added up, times the price below. For a contract token, its `total_supply`.
- **Approval, freeze and take back**: the asset's flags on Horizon. For a contract token, freeze and take back mean that its contract has a function for it, and approval is what the issuer's page says.
- **Verdict**: `judge`, in `scripts/lib/market-assets.ts`. It compares the token's decimals and functions with what the vault calls, and then looks at the approval flag.
- **Price a contract can read**: a value for the token in RedStone's feed on Stellar, which is the official one ([accrual.md](accrual.md#sources)), or in Reflector's, which is the market's.
- **Lending pools**: the token is asked for the balance of 26 lending contracts. Those are the 11 of ring 1, and the other 15 pools listed on 27 December 2026 in the public registry at `api.stellarindex.io`. When no contract holds any of a token, they are not asked.
- **Selling**: Horizon's `strict-send` path for each size, from USTRY to Circle's USDC, against RedStone's newest official value. It covers Stellar's exchange and the network's own pools, not pools in contracts. For those we ask one, the pool of Aquarius that `scripts/lib/market.ts` lists first among the swap contracts, with its own `estimate_swap`. Splitting a sale between places, or over days, would lose less, and we did not measure it.
- **USTRY's pools**: `scripts/lib/market.ts` names 11 lending contracts and 9 swap contracts. The network's own liquidity pools count as swap pools. They were found on 24 December 2026: the same registry lists the contracts of each protocol and their tokens, and every lending pool in it that answers `get_reserve_list` was asked whether it takes USTRY. One more lending contract came from a published list of USTRY holders. Together they held more than 99% of what Horizon says contracts hold.
- **Which assets to look for**: the Treasury list of RWA.xyz, the same registry and the issuers' pages.

Where each address and price came from:

<!-- figure:assets-sources -->

| Asset | Issuer or company | Address confirmed on | Read | Dollars per token | Price from | Price of |
|---|---|---|---|---:|---|---|
| USDY | Ondo | [ondo.finance](https://ondo.finance/.well-known/stellar.toml) | 30 December 2026 | 1.158523 | RedStone's feed on Stellar | 29 December 2026 |
| USTBL | Spiko | [public-api.spiko.io](https://public-api.spiko.io/v0/share-classes/) | 30 December 2026 | 1.108148 | [public-api.spiko.io](https://public-api.spiko.io/v0/net-asset-values/USTBL/latest) | 29 December 2026 |
| USTRY | Etherfuse | [etherfuse.com](https://etherfuse.com/.well-known/stellar.toml) | 30 December 2026 | 1.085223 | RedStone's feed on Stellar | 29 December 2026 |
| deJTRSY | Open Market Foundation, listed by Centrifuge | [centrifuge.io](https://centrifuge.io/.well-known/stellar.toml) | 30 December 2026 | 1.046050 | RedStone's feed on Stellar | 29 December 2026 |
| JTRSY | Centrifuge | [centrifuge.io](https://centrifuge.io/.well-known/stellar.toml) | 30 December 2026 | 1.125133 | [api.centrifuge.io](https://api.centrifuge.io) | 11 December 2026 |
| FLTT | WisdomTree | [stellar.wisdomtree.com](https://stellar.wisdomtree.com/.well-known/stellar.toml) | 30 December 2026 | 1.000000 | [app.rwa.xyz](https://app.rwa.xyz/assets/FLTTX.md) | 30 December 2026 |
| WTGX | WisdomTree | [stellar.wisdomtree.com](https://stellar.wisdomtree.com/.well-known/stellar.toml) | 30 December 2026 | 1.000000 | [app.rwa.xyz](https://app.rwa.xyz/assets/WTGXX.md) | 30 December 2026 |
| WTSY | WisdomTree | [stellar.wisdomtree.com](https://stellar.wisdomtree.com/.well-known/stellar.toml) | 30 December 2026 | 0.980000 | [app.rwa.xyz](https://app.rwa.xyz/assets/WTSYX.md) | 30 December 2026 |
| WTTS | WisdomTree | [stellar.wisdomtree.com](https://stellar.wisdomtree.com/.well-known/stellar.toml) | 30 December 2026 | 9.510000 | [app.rwa.xyz](https://app.rwa.xyz/assets/WTTSX.md) | 30 December 2026 |
| TIPS | WisdomTree | [stellar.wisdomtree.com](https://stellar.wisdomtree.com/.well-known/stellar.toml) | 30 December 2026 | 9.000000 | [app.rwa.xyz](https://app.rwa.xyz/assets/TIPSX.md) | 30 December 2026 |
| WTST | WisdomTree | [stellar.wisdomtree.com](https://stellar.wisdomtree.com/.well-known/stellar.toml) | 30 December 2026 | 9.000000 | [app.rwa.xyz](https://app.rwa.xyz/assets/WTSTX.md) | 30 December 2026 |
| WTLG | WisdomTree | [stellar.wisdomtree.com](https://stellar.wisdomtree.com/.well-known/stellar.toml) | 30 December 2026 | 7.330000 | [app.rwa.xyz](https://app.rwa.xyz/assets/WTLGX.md) | 30 December 2026 |

<!-- /figure -->

A price from app.rwa.xyz is the net asset value which that site publishes for the fund, with two decimals, and its date is the day of the page. We found no page of the issuer that a program can read.

## What it does not show

- **Who holds it.** One account holds <!-- figure:market-largest-share -->86%<!-- /figure --> of USTRY. We do not know who controls it, or whether it holds the bond for others.
- **Use outside Stellar.** An account can hold bonds for a bridge or a custodian, and a loan could be made against them elsewhere. RedStone's report above describes one such market. That looks like an ordinary balance here.
- **Lending without a pool**, by agreement between two parties.
- **New contracts and new assets.** The lists are from the days above. What came later is not in them until somebody adds it.

## Tolerance

| Command | Passes while |
|---|---|
| `pnpm market:figure --check` | USTRY's total, its swap pools and its largest account are within 15% of the record, its second account and all the others together are within 50%, lending pools hold less than $10,000, and what each size of sale loses, on the exchange and in the pool, is within 1 percentage point of the record |
| `pnpm market:assets --check` | the same without the quote for selling, the totals of rings 2 and 3 and the figure of RWA.xyz for Stellar are within 15%, each asset is within 30%, and no flag, feed, verdict or fee changed |
| `pnpm market:assets --recheck 2` | the same for the two largest assets of ring 2 only; it takes a few seconds |

`pnpm market:assets` without an option records new figures for the three rings. `pnpm market:figure --update` records ring 1 only, and then the two files differ until `pnpm market:assets` runs. After either, run `pnpm readme:figures`.

**The quote for selling was checked in another way until 2026-12-31.** The check passed while selling 100,000 bonds on the exchange cost 1% or less, a fixed limit, because this page said that such a sale was cheap. That day it cost 99.79%: the check failed, as it should, and the page was what was wrong. The page now says what the last record says, so the check compares the quotes of the moment with that record, up or down. When it fails, run `pnpm market:figure --selling` again and read [Selling instead](#selling-instead) again too: its sentences with a date are written by hand.

`--recheck` calls `recheckAssets(n)`, exported by `scripts/lib/market-assets-source.ts`. It returns, for each asset, the recorded and the current dollars and a list of problems, empty when the record still holds.
