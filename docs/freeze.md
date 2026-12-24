# Freezes and clawbacks

The issuer of a regulated bond can freeze any account and take bonds back from any account ([bond.md](bond.md)). The Potosí vault is one of those accounts. This page says what the vault does in each case, and what it cannot do.

The code is `contracts/vault/src/freeze.rs`. Everything goes through one function, `sync_freeze(user)`, that anyone can call without a signature.

## What happens

| The issuer | Effect in the vault |
|---|---|
| Freezes a user | That user's position stops at once, before anybody calls anything. It can only repay. Nobody else notices |
| Unfreezes the user | The position works again. If `sync_freeze` had stored the freeze, it has to be called again |
| Freezes the vault | Bonds cannot move, so everything stops except `repay` and `sync_freeze` |
| Unfreezes the vault | Everything works again, and nobody has lost anything |
| Takes bonds from the vault | The books say more than the vault holds until somebody calls `sync_freeze`, which decides who pays |
| Returns bonds to the vault | The next `sync_freeze` uses them against the shortfall, and adds the rest to the reserve |
| Starts requiring authorization | The bond refuses transfers of the vault until it is on the allowlist. The admin can switch on the [exit-only mode](#exit-only-mode) |

PTSI does not remember who issued it. The PTSI of a frozen position is as good as any other, and `redeem` pays it from the reserve.

## Who pays for a clawback

`sync_freeze(user)` compares:

```
missing = (total collateral + reserve) - (bonds held + shortfall)
```

If bonds are missing, they come out of:

1. the collateral of `user`, **only if the issuer has frozen that user right now**, down to zero;
2. the reserve, down to zero;
3. `shortfall`, a public counter of losses nobody has paid for.

If there are more bonds than expected, they lower `shortfall` first, and the rest goes to the reserve.

In both cases, if there is still a shortfall and the reserve has bonds (from redemption fees or sales since the loss), the reserve pays for it.

After every `sync_freeze`, exactly:

```
total collateral + reserve == bonds held + shortfall
```

`health()` shows the three numbers: `bonds_expected` is the left side. A shortfall is only possible with an empty reserve. Calling it again changes nothing and emits nothing.

| 1,000 bonds of collateral, reserve of 100 | Position | Reserve | Shortfall |
|---|---:|---:|---:|
| User frozen, 400 taken | 600 | 100 | 0 |
| User frozen, 1,000 taken | 0 | 100 | 0 |
| User frozen, 1,250 taken | 0 | 0 | 150 |
| User not frozen, 40 taken | 1,000 | 60 | 0 |
| User not frozen, 150 taken | 1,000 | 0 | 50 |

## State of the position

- `Frozen` is stored when `sync_freeze` finds the user frozen by the issuer.
- It goes back to `Active` when `sync_freeze` finds the user unfrozen, **unless the position lost collateral to a clawback**. Then it stays frozen for good, even if the issuer unfreezes the user and returns the bonds. The debt can still be repaid. What is left of the collateral stays in the vault: there is no function to release it.

## Exit-only mode

`set_exit_only(true)`, by the admin, rejects `deposit`, `mint`, `pay` and `sell` with `ExitOnly`. Everything that lets people leave keeps working: `repay`, `withdraw`, `redeem`, `redeem_from`, `close`, `sync_freeze`. It can be switched off again.

It does not make the bond accept transfers. If the issuer already requires authorization and the vault does not have it, bonds cannot leave either.

## Events

| Event | When | Data |
|---|---|---|
| `loss_booked` | Bonds were missing | user (topic), `missing`, `from_position`, `from_reserve`, `to_shortfall` |
| `excess_booked` | Extra bonds were found | `excess`, `to_shortfall`, `to_reserve` |
| `shortfall_covered` | The reserve paid for an older loss | `amount`, `shortfall` left |
| `position_frozen`, `position_unfrozen` | The stored state changed | user (topic) |
| `vault_frozen`, `vault_unfrozen` | The first `sync_freeze` that sees the change | |
| `exit_only_set` | The admin switched the mode | `on` |

In `loss_booked` the user is whoever `sync_freeze` was called with. They lost `from_position`, which can be zero.

## What risk remains

- **The vault cannot tell whose bonds were taken.** A clawback names the vault, not a user. It can only be pinned on a position that the issuer also froze. If the issuer takes bonds without freezing anybody, everyone shares the loss: first the reserve, then the shortfall.
- **The first call decides, and anyone can make it.** If the issuer freezes Alice, takes her bonds, and somebody calls `sync_freeze(Bob)` before `sync_freeze(Alice)`, the loss goes to the reserve and the shortfall, and it is not moved to Alice afterwards. Alice herself can do this, and withdraw everything if she is ever unfrozen. Whoever operates the vault should call `sync_freeze` with the frozen user right after a clawback, ideally in the same ledger. The vault cannot prevent it: it has no list of frozen users.
- **Two frozen users at once.** If both are frozen when a loss is booked, it falls on the one named in the call, up to all their collateral, even if the bonds were taken because of the other.
- **Nothing happens until somebody calls.** Between a clawback and `sync_freeze`, withdrawals and redemptions go on as if nothing was missing.
- **A shortfall falls on the last to leave.** It is not shared out. Withdrawals and redemptions are paid in full while the vault has bonds, and then the bond refuses the transfer (its code 100). `health()` shows it in advance.
- **New reserve pays for old losses.** Bonds sold to the vault while there is a shortfall go to cover it at the next `sync_freeze`, and then they are not there to redeem.
- **Debt without collateral.** A position that lost its collateral keeps its debt. Nobody can close it, and only its owner can repay it. The PTSI it issued is then backed by the rest of the vault.
