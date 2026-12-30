# Freezes and clawbacks

The issuer of a regulated bond can freeze any account and take bonds back from any account ([bond.md](bond.md)). The Potosí vault is one of those accounts. This page says what the vault does in each case, and what it cannot do.

The vault learns of a freeze by asking the bond `authorized(address)`, about the user and about itself ([whose freeze counts](security.md#whose-freeze-counts)).

The code is `contracts/vault/src/freeze.rs`. It has three functions:

| Function | Who | What |
|---|---|---|
| `sync_freeze(user)` | anyone, no signature | Books freezes, returned bonds, and a loss **only against a user the issuer has frozen** |
| `write_off_loss()` | admin | Books the loss nobody has paid for, against the reserve and then as shortfall |
| `release_position(user)` | admin | Reopens a position that lost collateral, once the issuer has unfrozen the user |

## What happens

| The issuer | Effect in the vault |
|---|---|
| Freezes a user | That user's position stops at once, before anybody calls anything. It can only repay. Nobody else notices |
| Unfreezes the user | The position works again. If `sync_freeze` had stored the freeze, it has to be called again |
| Freezes the vault | Bonds cannot move, so everything stops except `repay` and `sync_freeze` |
| Unfreezes the vault | Everything works again, and nobody has lost anything |
| Takes bonds from the vault | There is an unbooked loss. Bonds stop leaving the vault, and no PTSI is issued, until it is booked |
| Returns bonds to the vault | They clear an unbooked loss by themselves. What is above that lowers the shortfall at the next `sync_freeze`, and the rest goes to the reserve |
| Starts requiring authorization | The bond refuses transfers of the vault until it is on the allowlist. The admin can switch on the [exit-only mode](#exit-only-mode) |

PTSI does not remember who issued it. The PTSI of a frozen position is as good as any other, and `redeem` pays it from the reserve.

## The books

At any moment, exactly:

```
total collateral + reserve == bonds held + shortfall + unbooked
```

- `bonds held` is the vault's real balance at the bond.
- `shortfall` is a public counter: losses that were written off and that nothing has paid for.
- `unbooked` is not stored. It is what makes the equation true: whatever is missing right now. Only the issuer can make it positive. When it is negative there are more bonds than expected, and the next `sync_freeze` books them, so after a `sync_freeze` it is zero or positive.

`health()` gives three of the numbers. There is an unbooked loss while `bonds_held + shortfall < bonds_expected`.

After every `sync_freeze` and every `write_off_loss` that books something, a shortfall is only possible with an empty reserve.

## Who pays for a clawback

1. **The frozen holder.** `sync_freeze(user)`, if the issuer has that user frozen right now, takes the missing bonds out of their collateral, down to zero. With any other user it books no loss, so having a stranger synced first does not help the holder.
2. **The reserve, and then the shortfall.** Only `write_off_loss()`, by the admin, for whatever is still unbooked.

If the issuer returns bonds, they count in this order: an unbooked loss, the shortfall, the reserve.

If there is a shortfall and the reserve has bonds (from redemption fees or sales since the loss), the next `sync_freeze` pays for it out of the reserve.

| 1,000 bonds of collateral, reserve of 100 | After `sync_freeze(user)` | After `write_off_loss()` |
|---|---|---|
| User frozen, 400 taken | position 600, nothing unbooked | the same |
| User frozen, 1,250 taken | position 0, unbooked 250 | reserve 0, shortfall 150 |
| User not frozen, 40 taken | unbooked 40 | reserve 60, shortfall 0 |
| User not frozen, 150 taken | unbooked 150 | reserve 0, shortfall 50 |

## While a loss is unbooked

| Stops, with `UnbookedLoss` | Keeps working |
|---|---|
| `withdraw`, `redeem`, `redeem_from`, `close`, `mint`, `pay`, `sell` | `repay`, `deposit`, `agent_topup`, `agent_repay`, `set_agent`, `revoke_agent`, `sync_freeze` and every admin function |

Without this, whoever left first would get everything and the last ones would pay. One missing unit is enough to stop. Extra bonds never stop anything.

The check compares the books with the vault's balance at the bond. That is one more call to the bond in each of the seven functions, and one more entry to read in `mint` and `pay`, which do not move bonds.

## What the operator should do after a clawback

1. `sync_freeze(holder)`, with the user the issuer froze. **Always before writing off.**
2. Look at `health()`. If nothing is missing, everybody can leave again.
3. If the issuer says it will return the bonds, wait. Otherwise, `write_off_loss()`. It cannot be undone: a later `sync_freeze` does not move that loss back to the holder.
4. If the issuer unfreezes the holder, `release_position(holder)`, so that they can take out what they have left.

## State of the position

- `Frozen` is stored when `sync_freeze` finds the user frozen by the issuer.
- It goes back to `Active` when `sync_freeze` finds the user unfrozen, **unless the position lost collateral to a clawback**. Then it stays frozen until the admin calls `release_position`.
- `release_position` answers `PositionFrozen` while the issuer has the user frozen, and does nothing to a position that lost nothing. It moves no bonds and no debt. Afterwards it is an ordinary position: with debt, the borrowing limit applies, and it can be closed if it is over the close line.

## Exit-only mode

`set_exit_only(true)`, by the admin, rejects `deposit`, `mint`, `pay` and `sell` with `ExitOnly`. Everything that lets people leave keeps working: `repay`, `withdraw`, `redeem`, `redeem_from`, `close`, `sync_freeze`. An unbooked loss still stops exits in this mode. It can be switched off again.

It does not make the bond accept transfers. If the issuer already requires authorization and the vault does not have it, bonds cannot leave either.

## Events

| Event | When | Data |
|---|---|---|
| `loss_booked` | A frozen user paid for missing bonds | user (topic), `amount`, `collateral` left, `unbooked` left |
| `loss_written_off` | The admin booked the rest | `missing`, `from_reserve`, `to_shortfall` |
| `excess_booked` | Extra bonds were found | `excess`, `to_shortfall`, `to_reserve` |
| `shortfall_covered` | The reserve paid for an older loss | `amount`, `shortfall` left |
| `position_frozen`, `position_unfrozen` | `sync_freeze` changed the stored state | user (topic) |
| `position_released` | The admin reopened the position | user (topic) |
| `vault_frozen`, `vault_unfrozen` | The first `sync_freeze` that sees the change | |
| `exit_only_set` | The admin switched the mode | `on` |

## What risk remains

**The admin**

- Can: decide when a loss is written off, and so when exits open again; reopen a position after the issuer unfreezes the user; pause issuance; switch the exit-only mode.
- Cannot: take bonds or PTSI, choose who pays, charge a position that the issuer has not frozen, stop `repay`, or reopen a position the issuer keeps frozen.
- Can make a mistake: writing off before syncing the frozen holder saves the holder and charges everybody else. Whoever watches can prevent it, because `sync_freeze` needs no permission.
- **Is needed.** If a loss is larger than what the frozen holder has, or nobody was frozen, exits stay closed until the admin writes it off or the bonds come back. If the admin key is lost, that can be forever: only the admin can propose another ([security.md](security.md#not-defended-and-accepted)).

**The issuer and the rest**

- **The vault cannot tell whose bonds were taken.** A clawback names the vault, not a user. It can only be pinned on a position that the issuer also froze.
- **Any frozen holder can be made to pay.** If two are frozen, the one synced first pays, up to all their collateral, even if the bonds were taken because of the other. The same happens to a holder frozen for another reason when a loss that is not theirs is unbooked. Anyone can make that call. The admin cannot give the collateral back.
- **A holder unfrozen before the sync does not pay.** The loss can then only be written off. With a Stellar asset as the bond, an account can bring that about by itself: [S-11](security.md#s-11).
- **Exits pause until the loss is booked**, for everybody, even for one missing unit. Debt can be repaid meanwhile.
- **Deposits do not pause.** Bonds deposited while a loss is unbooked cannot be withdrawn until it is booked.
- **A shortfall falls on the last to leave.** After a write-off exits are open again and the shortfall is not shared out: they are paid in full while the vault has bonds, and then the bond refuses the transfer (its code 100). `health()` shows it in advance.
- **New reserve pays for old losses.** Bonds sold to the vault while there is a shortfall go to cover it at the next `sync_freeze`, and then they are not there to redeem.
- **Debt without collateral.** A position that lost its collateral keeps its debt, and the PTSI it issued is backed by the rest of the vault.
- **The clock of `close` does not stop during a freeze.** A position reported over the [close line](vault.md#closing-a-position) before the freeze can be closed as soon as it is released or unfrozen, if it is still over it and 24 hours have passed. Losing collateral to a clawback can put a position over the line without any fall of the price.
