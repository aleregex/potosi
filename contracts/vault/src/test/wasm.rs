//! The compiled vault behaves like the native one used by the other tests.

use super::*;

/// Needs `stellar contract build` in this crate first.
#[test]
#[ignore = "needs the compiled vault"]
fn the_compiled_vault_runs_the_main_flow() {
    let path = concat!(
        env!("CARGO_MANIFEST_DIR"),
        "/target/wasm32v1-none/release/potosi_vault.wasm"
    );
    let wasm = std::fs::read(path).expect("run `stellar contract build` first");
    let s = Setup::deploy(NO_CAPS, |env, args| env.register(wasm.as_slice(), args));
    let user = s.user(1_000 * UNIT);

    s.accept(Op::Deposit, &user, 1_000 * UNIT);
    s.reject(Op::Mint, &user, LIMIT_1000 + 1, Error::AboveLimit);
    s.accept(Op::Mint, &user, LIMIT_1000 / 2);
    s.reject(Op::Withdraw, &user, 500 * UNIT + 1, Error::AboveLimit);
    s.accept(Op::Withdraw, &user, 500 * UNIT);
    s.reject(Op::Pay, &user, 1, Error::AboveLimit);
    s.accept(Op::Repay, &user, UNIT);
    s.accept(Op::Pay, &user, UNIT);

    s.set_oracles(NAV * 102 / 100);
    s.reject(Op::Mint, &user, 1, Error::PriceDeviation);
    s.set_oracles(0);
    s.reject(Op::Mint, &user, 1, Error::NotEnoughOracles);
    s.at(96 * HOUR + 1);
    s.reject(Op::Mint, &user, 1, Error::StalePrice);
    s.vault.pause();
    s.reject(Op::Mint, &user, 1, Error::Paused);
    s.bond.freeze(&user);
    s.reject(Op::Withdraw, &user, 1, Error::PositionFrozen);
    s.accept(Op::Repay, &user, UNIT);
    s.bond.unfreeze(&user);
    s.bond.set_auth_required(&true);
    s.reject(Op::Deposit, &user, UNIT, Error::NotAuthorized);
}
