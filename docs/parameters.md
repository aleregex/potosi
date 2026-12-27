# Parameters

Values the mock (`lib/potosi/params.ts`) and the contracts share. Amounts and prices use 7 decimals.

| Parameter | Value | Why |
|---|---|---|
| Mint limit, official price up to 12 h old | 90% | A Treasury bond moves little in a day; 10% covers it many times over. |
| Mint limit, 12 h to 72 h | Straight line from 90% to 80%, rounded down to the basis point | The longer without an official price, the more could have changed. |
| Mint limit, 72 h to 96 h | 80% | Covers a normal weekend plus a holiday. |
| Older than 96 h | New minting paused | Past a long weekend the data is not trusted for new debt. Repay and redeem stay on. |
| Fee for selling to the vault | 0.20% | |
| Redemption fee | 0.10% | |
| Max gap between accrual price and oracle median | 0.50% of the accrual price | Above it, no minting. |
| Accrual rate | 0.0000800 per day (about 2.92% a year), simple, rounded down | Below the 0.0000827 per day that a real bond, USTRY, grew on average from May to December 2026. The accrual price still ran ahead of its next official value in 82 of 643 updates, by at most 1.816 basis points, mostly after a repeated value or a fall ([accrual.md](accrual.md)). It was 0.0001000 until 2026-12-24, which was faster than that bond. |
| Accrual cap | 7 days | Accrual stops growing if the issuer goes silent. |
| Oracle reading max age | 2 h | Older readings are dropped. |
| Oracle range | 5% around the accrual price | Readings outside are dropped before the median. |
| Minimum valid oracles | 2 | Fewer and there is no median, so no minting. |
| Median with an even count | The lower of the two middle values | The conservative side for minting. |
| Max move of the official price in 24 hours | 1%, up or down | Measured from every value in force during the last 24 hours, so small steps do not add up ([price.md](price.md#report-limits)). It does not limit how often the value turns around ([S-14](security.md#s-14)). The real bond moved at most 0.015%. Larger reports are rejected. |
| Min time between official prices | 1 h | Between their own times and between their arrivals. The real bond's values usually come 12 hours apart. It also bounds how many values the contract keeps. |

## Decisions on points the brief left open

- **Selling to the vault** is priced at the accrual price, the same price redemption uses, so selling and redeeming straight back always loses both fees. It still obeys the same freshness and oracle checks as minting, because it issues PTSI.
- **Redemption** is paid from the reserve. When the reserve cannot cover an amount, `redeem_from` lets the caller name a position, which must owe more than 80% of its collateral's value (`redeem_from_min_ltv_bps = 8000`). A contract cannot search every position for the least covered one, so the caller names it and the contract checks it.
- **Redemption** is priced at the accrual price alone, so it never depends on the oracles and is always available.
- **Withdrawing** with debt outstanding needs a valid price and limit; with no debt it always works.
- **Repaying more than is owed** is rejected rather than trimmed.
- **A frozen position** cannot deposit, mint, pay, sell or withdraw. It can repay.
- **Agent permission**: the agent key can move the owner's wallet bonds into the owner's vault and burn the owner's wallet PTSI against the owner's debt, each up to a signed total and until an expiry. It can never move value out.

Some values are invented and are listed in [simulated.md](simulated.md): the starting official price, 1.0850000; the bond's yield, 0.0001150 per day; and the issuer's calendar, business days at 21:00 UTC. The mock uses all three. The yield is also used by contract tests, by the week in [price-week.md](price-week.md) and by `report-nav.ts --simulated`. It is faster than the accrual rate and than what USTRY did, so a test that uses it says nothing about a real bond: that is measured in [accrual.md](accrual.md).
