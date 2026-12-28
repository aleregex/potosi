#!/usr/bin/env bash
# Runs every contract check and stops at the first failure.
#
#   scripts/check-contracts.sh           build, format, clippy and tests
#   scripts/check-contracts.sh --long    the same, plus the ignored (long) tests
#   scripts/check-contracts.sh --tests-only   only the tests; needs only cargo
#   scripts/check-contracts.sh --quick   reserved; currently skips nothing
#
# Needs rustup, which installs what contracts/rust-toolchain.toml lists, and,
# except with --tests-only, the stellar CLI.
set -euo pipefail

# The tests of price, vault and desk load the files that `stellar contract build` makes
# here (see POTOSI_TEST_WASM below), so the vault and the desk go last.
CRATES="bond price ptsi test-oracle vault desk"

usage() {
  echo "usage: $0 [--quick] [--long] [--tests-only]" >&2
}

long=0
tests_only=0
for arg in "$@"; do
  case "$arg" in
    --long) long=1 ;;
    --tests-only) tests_only=1 ;;
    --quick) ;;
    -h | --help) usage; exit 0 ;;
    *) usage; exit 2 ;;
  esac
done

root="$(cd "$(dirname "$0")/.." && pwd)"
log="$(mktemp)"
trap 'rm -f "$log"' EXIT

# A shared target directory would move the Wasm files away from the paths the
# deploy scripts read.
unset CARGO_TARGET_DIR POTOSI_TEST_WASM

tools="cargo"
[ "$tests_only" -eq 1 ] || tools="cargo stellar"
for tool in $tools; do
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

if [ "$tests_only" -eq 0 ]; then
  step test-wasm "format" cargo fmt --check
  step test-wasm "clippy" cargo clippy --all-features -- -D warnings
  # From here on, test the Wasm that would be deployed.
  export POTOSI_TEST_WASM=stellar
fi

summary=""
for crate in $CRATES; do
  if [ "$tests_only" -eq 0 ]; then
    step "$crate" "build" stellar contract build
    step "$crate" "format" cargo fmt --check
    step "$crate" "clippy" cargo clippy --all-targets -- -D warnings
  fi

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
if [ "$tests_only" -eq 1 ]; then
  echo "All contract tests passed."
else
  echo "All contract checks passed."
fi
printf '%s' "$summary"
