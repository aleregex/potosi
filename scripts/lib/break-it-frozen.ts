/** Frozen collateral: the bond issuer freezes a holder, who then tries to take value out. */
import { ONE } from "./break-it.ts";
import {
  account,
  BOND,
  position,
  Run,
  send,
  VAULT,
  view,
  type Signer,
} from "./break-it-net.ts";
import { deposit, mintCall } from "./break-it-terms.ts";

const frozenAtBond = (user: Signer) => view(BOND, "is_frozen", "--addr", user.address) === true;

/** Unfreezes and releases, whatever step the attack reached. */
function restore(run: Run, issuer: Signer, user: Signer): void {
  const steps: [string, string, string[]][] = [
    [BOND, "issuer: unfreeze", ["unfreeze", "--addr", user.address]],
    [VAULT, "admin: release_position", ["release_position", "--user", user.address]],
    [VAULT, "sync_freeze, to reopen the position", ["sync_freeze", "--user", user.address]],
  ];
  for (const [id, label, call] of steps) {
    try {
      send(label, id, issuer, call);
    } catch (error) {
      run.check(false, `restore: ${label} failed: ${(error as Error).message}`);
    }
  }
  const open = !frozenAtBond(user) && position(user.address).state === 0;
  run.check(open, `the account ${user.address} is still frozen`);
  if (open) console.log("  restored: the account is unfrozen and its position active");
}

export function frozenCollateral(run: Run, issuer: Signer | null): void {
  if (!issuer) throw new Error("needs the issuer identity");
  const user = account("frozen");
  const stranger = account("stranger");
  deposit(user, 200n * ONE);
  send("setup: the user mints 100 PTSI", VAULT, user, mintCall(user.address, 100n * ONE));

  try {
    send("issuer: freeze the user at the bond", BOND, issuer, ["freeze", "--addr", user.address]);
    const sync = ["sync_freeze", "--user", user.address];
    send("a stranger records the freeze (sync_freeze)", VAULT, stranger, sync);
    run.check(position(user.address).state === 1, "the position is not marked frozen");

    run.rejected("the frozen user mints 1 PTSI", 8, user, mintCall(user.address, ONE));
    const withdraw = ["withdraw", "--user", user.address, "--amount", `${ONE}`];
    run.rejected("the frozen user withdraws 1 bond", 8, user, withdraw);

    console.log("  control: repaying still works");
    const repay = ["repay", "--user", user.address, "--amount", `${10n * ONE}`];
    send("the frozen user repays 10 PTSI", VAULT, user, repay);
    run.check(position(user.address).debt === 90n * ONE, "repay while frozen did not happen");
  } finally {
    restore(run, issuer, user);
  }
}
