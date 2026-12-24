#!/usr/bin/env bash
# Runs every contract check and stops at the first failure.
#
#   scripts/check-contracts.sh           build, format, clippy and tests
#   scripts/check-contracts.sh --long    the same, plus the ignored (long) tests
#   scripts/check-contracts.sh --quick   reserved; currently skips nothing
#
# Needs the Rust toolchain with the wasm32v1-none target, rustfmt, clippy and
# the stellar CLI.
set -euo pipefail

# The vault's tests load the compiled bond, price and PTSI contracts, so the
# order matters.
CRATES="bond price ptsi test-oracle vault"

usage() {
  echo "usage: $0 [--quick] [--long]" >&2
}

long=0
for arg in "$@"; do
  case "$arg" in
    --long) long=1 ;;
    --quick) ;;
    -h | --help) usage; exit 0 ;;
    *) usage; exit 2 ;;
  esac
done

root="$(cd "$(dirname "$0")/.." && pwd)"
log="$(mktemp)"
trap 'rm -f "$log"' EXIT

# A shared target directory would move the Wasm files away from the paths the
# vault's tests read.
unset CARGO_TARGET_DIR

for tool in cargo stellar; do
  command -v "$tool" >/dev/null 2>&1 || {
    echo "FAILED: '$tool' is not installed" >&2
    exit 1
  }
done

step() {
  local crate="$1" name="$2"
  shift 2
  echo "==> $crate: $name"
  if ! (cd "$root/contracts/$crate" && "$@") 2>&1 | tee -a "$log"; then
    echo "FAILED: contracts/$crate, step '$name'" >&2
    exit 1
  fi
}

# Sums one counter ("passed" or "ignored") over every test binary in the log.
count() {
  awk -v key="$1;" '/^test result:/ { for (i = 2; i <= NF; i++) if ($i == key) n += $(i - 1) } END { print n + 0 }' "$log"
}

summary=""
for crate in $CRATES; do
  step "$crate" "build" stellar contract build
  step "$crate" "format" cargo fmt --check
  step "$crate" "clippy" cargo clippy --all-targets -- -D warnings

  : >"$log"
  step "$crate" "test" cargo test
  passed="$(count passed)"
  ignored="$(count ignored)"
  line="$crate: ok, $passed tests passed, $ignored ignored"

  if [ "$long" -eq 1 ] && [ "$ignored" -gt 0 ]; then
    : >"$log"
    step "$crate" "long tests" cargo test -- --ignored
    line="$line, $(count passed) long tests passed"
  fi

  echo "$line"
  summary="$summary$line"$'\n'
done

echo
echo "All contract checks passed."
printf '%s' "$summary"
