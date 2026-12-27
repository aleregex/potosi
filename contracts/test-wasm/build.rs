//! Compiles the contracts behind the enabled features with the same command as
//! `stellar contract build`, so that `cargo test` needs only cargo.
//!
//! Of the CLI's later steps, only the one the SDK demands is done: removing the
//! unused entries of the contract's interface description. Adding the CLI's
//! version to the metadata and running `wasm-opt` are not, so the code tested is
//! the compiler's own output.
//!
//! With `POTOSI_TEST_WASM=stellar` nothing is compiled here: the files that
//! `stellar contract build` left in each crate are used as they are.
//! `scripts/check-contracts.sh` does that, to test the Wasm that is deployed.

use std::{
    collections::HashSet,
    env, fs,
    path::{Path, PathBuf},
    process::Command,
};

use soroban_spec::{read, shaking};
use stellar_xdr::{Limits, WriteXdr};

const SOURCE: &str = "POTOSI_TEST_WASM";
const CONTRACTS: [&str; 4] = ["bond", "price", "ptsi", "vault"];

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-env-changed={SOURCE}");
    let from_cli = match env::var(SOURCE).as_deref() {
        Err(env::VarError::NotPresent) => false,
        Ok("stellar") => true,
        other => panic!("{SOURCE} can only be `stellar`, not {other:?}"),
    };
    let here = PathBuf::from(env::var_os("CARGO_MANIFEST_DIR").unwrap());
    let out = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let mut modules = String::new();
    for name in CONTRACTS {
        if env::var_os(format!("CARGO_FEATURE_{}", name.to_uppercase())).is_none() {
            continue;
        }
        let wasm = if from_cli {
            built_by_cli(&here, name)
        } else {
            remove_unused_spec(&build(&here, name))
        };
        let file = out.join(format!("{name}.wasm"));
        fs::write(&file, wasm).unwrap();
        modules += &format!(
            "pub mod {name} {{ soroban_sdk::contractimport!(file = {:?}); }}\n",
            file.to_str().expect("the path is not UTF-8")
        );
    }
    fs::write(out.join("contracts.rs"), modules).unwrap();
}

/// Where a release build leaves a contract, inside its target directory.
fn wasm_in(target: &Path, name: &str) -> PathBuf {
    target
        .join("wasm32v1-none/release")
        .join(format!("potosi_{name}.wasm"))
}

fn read_wasm(path: &Path) -> Vec<u8> {
    fs::read(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

fn built_by_cli(here: &Path, name: &str) -> Vec<u8> {
    let path = wasm_in(&here.parent().unwrap().join(name).join("target"), name);
    println!("cargo:rerun-if-changed={}", path.display());
    read_wasm(&path)
}

fn build(here: &Path, name: &str) -> Vec<u8> {
    let contract = here.parent().unwrap().join(name);
    for input in ["src", "Cargo.toml", "Cargo.lock"] {
        println!("cargo:rerun-if-changed={}", contract.join(input).display());
    }

    // The cargo that runs this script holds the lock of its own target
    // directory until it ends, so building there would wait forever. This
    // directory is used by nothing else; parallel runs take turns on its lock.
    // It is also apart from the files `stellar contract build` leaves.
    let target = here.join("target").join("contracts");
    let status = Command::new(env::var_os("CARGO").unwrap())
        .current_dir(&contract)
        .args(["rustc", "--locked", "--release", "--crate-type=cdylib"])
        .args(["--target=wasm32v1-none", "--target-dir"])
        .arg(&target)
        // Tells soroban-sdk that whoever builds removes the unused interface
        // entries afterwards, as `remove_unused_spec` does.
        .env("SOROBAN_SDK_BUILD_SYSTEM_SUPPORTS_SPEC_SHAKING_V2", "1")
        // Settings of the outer build (clippy's wrapper, the one that measures
        // coverage, their flags) are not meant for the contract.
        .env_remove("CARGO_ENCODED_RUSTFLAGS")
        .env_remove("RUSTFLAGS")
        .env_remove("RUSTC_WRAPPER")
        .env_remove("RUSTC_WORKSPACE_WRAPPER")
        .status()
        .expect("cargo did not start");
    assert!(
        status.success(),
        "contracts/{name} did not compile to Wasm: the reason is above. If the \
         wasm32v1-none target is missing, run `rustup target add wasm32v1-none` \
         in contracts/"
    );
    read_wasm(&wasm_in(&target, name))
}

const SPEC_SECTION: &[u8] = b"contractspecv0";

/// Keeps only the interface entries that the contract uses. The SDK marks those
/// in the data section, and the official library finds the marks.
fn remove_unused_spec(wasm: &[u8]) -> Vec<u8> {
    let markers = shaking::find_all(wasm);
    let entries = read::from_wasm(wasm).expect("the contract has no interface");
    let mut seen = HashSet::new();
    let mut spec = Vec::new();
    for entry in shaking::filter(entries, &markers) {
        let xdr = entry.to_xdr(Limits::none()).unwrap();
        if seen.insert(xdr.clone()) {
            spec.extend(xdr);
        }
    }

    // A Wasm file is an 8-byte header and sections: id, size, content. Custom
    // sections have id 0 and start with their name.
    let (header, mut rest) = wasm.split_at(8);
    let mut result = header.to_vec();
    while let Some((&id, after_id)) = rest.split_first() {
        let (size, content) = read_leb(after_id);
        let (content, next) = content.split_at(size);
        if id != 0 || !is_named(content, SPEC_SECTION) {
            result.extend(&rest[..rest.len() - next.len()]);
        }
        rest = next;
    }
    let mut content = leb(SPEC_SECTION.len());
    content.extend(SPEC_SECTION);
    content.extend(spec);
    result.push(0);
    result.extend(leb(content.len()));
    result.extend(content);
    result
}

fn is_named(custom_section: &[u8], name: &[u8]) -> bool {
    let (length, rest) = read_leb(custom_section);
    &rest[..length] == name
}

/// Reads an unsigned LEB128 number and returns it with the bytes after it.
fn read_leb(bytes: &[u8]) -> (usize, &[u8]) {
    let mut value = 0;
    for (i, byte) in bytes.iter().enumerate() {
        value |= usize::from(byte & 0x7f) << (7 * i);
        if byte & 0x80 == 0 {
            return (value, &bytes[i + 1..]);
        }
    }
    panic!("the Wasm file ends inside a number");
}

fn leb(mut value: usize) -> Vec<u8> {
    let mut bytes = Vec::new();
    loop {
        let byte = (value & 0x7f) as u8;
        value >>= 7;
        if value == 0 {
            bytes.push(byte);
            return bytes;
        }
        bytes.push(byte | 0x80);
    }
}
