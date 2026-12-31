# Several bonds, one dollar

A design, not a feature. Nothing on this page is written in code or deployed. Today one vault holds one bond, and PTSI accepts one vault for ever ([vault.md](vault.md#ptsi)).

## The choice

**One vault per bond, and one PTSI that accepts a list of vaults.** The other way, one vault holding every bond, puts all of them behind one freeze: an issuer that freezes that address would stop the bonds of the others. With a vault for each, a freeze or a clawback stays in its own books, and the vault that is already tested changes little.

## What changes

**PTSI**

- `set_vault`, once, becomes a list: `add_vault(vault, cap)` and `retire_vault(vault)`. A retired vault can burn and no longer mint.
- `mint` and `burn_from_vault` count per vault what it has issued less what it has burned, and `mint` stops at that vault's cap. A bad bond can then do damage only up to its cap.
- Adding a vault becomes the most dangerous power in the system: a false vault could create dollars out of nothing. It needs several signatures and a public delay long enough for holders to leave. Today that power ends with the first call, and giving that up is the real price of this design.

**Vault**

- It must accept PTSI issued by another vault, for repaying and for redeeming. Its first invariant, supply plus `surplus` equals debt plus `sold`, no longer holds alone. It holds for the sum of all vaults, and each vault keeps its own difference.
- A redeemer would choose the best bond, and leave the worst for the last. So redemption needs a rule: every bond pays its official value less a fee, and the fee grows as that vault's reserve empties.
- `settle` compares debt with the PTSI that exists. It has to use the total of all vaults.
- A loss in one bond is shared by everybody who holds PTSI. The reserve of its own vault pays first. What is left has to be shown, per vault, before anybody accepts the dollar.
- Bonds with other than 7 decimals need amounts converted at the edge, always rounded in the vault's favor. A bond without `authorized` needs an adapter that answers whether its issuer has stopped a holder.

**Price contract**

- None in its rules. One instance per bond, as now, each with its own reporter, feeds, accrual rate and limits. A bond with one feed gets [lower limits](parameters.md#a-bond-with-one-price-feed). The app's bond on testnet has three sources, and its rules ask for two readings that agree.

## What must be tested

1. The sum over all vaults: supply plus every `surplus` equals every debt plus every `sold`, after each step of random sequences with several vaults, bonds and users.
2. A vault at its cap, retired or not on the list cannot create one unit.
3. PTSI issued by one vault repays and redeems in another, and no order of steps ends with more value than it started with.
4. One bond frozen, clawed back or with its price gone: the other vaults keep working, and the loss shown is the loss there is.
5. A run on one vault: everybody redeems the same bond at once.
6. Decimals 5 and 18: no rounding ever favors the user.
7. Adding a vault: too few signatures, before the delay, twice, and an address that is not a contract.

## What it means for what exists

PTSI cannot be upgraded, and its vault cannot be changed. This would be a new PTSI, new vaults and a move by each holder: repay in the old one, borrow in the new one. An audit comes before any of it holds real money.
