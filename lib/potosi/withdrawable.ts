/** How many deposited bonds can go back to the wallet, by the vault's own rule. */
import type { Health, Position, PriceInfo } from "./client";
import { minCollateral } from "./pricing";
import { SCALE } from "./units";

/**
 * The most that `withdraw` lets through. Without a debt, everything. With one,
 * what is left has to carry it at today's limit, so the bonds that stay are
 * rounded up and this is rounded down. Nothing while there is no price for
 * that, while the issuer stopped the account, or while the vault is short.
 */
export function mostWithdrawable(
  { collateral, debt, state }: Position,
  { mintPrice, maxLtvBps }: Pick<PriceInfo, "mintPrice" | "maxLtvBps">,
  { frozen, unbooked }: Pick<Health, "frozen" | "unbooked">,
): bigint {
  if (state !== "active" || frozen || unbooked > 0n) return 0n;
  if (debt === 0n) return collateral;
  if (mintPrice === null || mintPrice === 0n || maxLtvBps === 0) return 0n;
  const stays = minCollateral(debt, mintPrice, maxLtvBps);
  return stays < collateral ? collateral - stays : 0n;
}

/**
 * The most the screens offer: with a debt it is cut to hundredths of a bond, a
 * figure that can be read and typed. Without one it is every last unit.
 */
export function offeredToWithdraw(withdrawable: bigint, owed: bigint): bigint {
  const hundredth = SCALE / 100n;
  return owed === 0n ? withdrawable : (withdrawable / hundredth) * hundredth;
}

/** The deposited bonds that a debt keeps from leaving, by what the screens offer. Giving all of it back frees them. */
export function heldByDebt(kept: bigint, withdrawable: bigint, owed: bigint): bigint {
  const offered = offeredToWithdraw(withdrawable, owed);
  return owed === 0n || offered >= kept ? 0n : kept - offered;
}
