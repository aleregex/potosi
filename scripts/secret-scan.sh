#!/usr/bin/env bash
# Fails if a tracked file contains something that looks like a secret.
# Only file names and line numbers are printed, never the matching text.
#
#   scripts/secret-scan.sh               scan the tracked files
#   scripts/secret-scan.sh --self-test   prove that the patterns match
set -euo pipefail

NAMES=(
  "Stellar secret key"
  "private key block"
  "GitHub token"
  "GitHub fine-grained token"
  "AWS access key id"
  "Google API key"
  "Slack token"
  "sk- API key"
)
PATTERNS=(
  '(^|[^A-Z0-9])S[A-Z2-7]{55}($|[^A-Z0-9])'
  '-----BEGIN ([A-Z0-9]+ )*PRIVATE KEY( BLOCK)?-----'
  'gh[pousr]_[A-Za-z0-9]{36}'
  'github_pat_[A-Za-z0-9_]{50}'
  '(^|[^A-Z0-9])AKIA[0-9A-Z]{16}($|[^A-Z0-9])'
  'AIza[0-9A-Za-z_-]{35}'
  'xox[abprs]-[0-9A-Za-z-]{20}'
  '(^|[^A-Za-z0-9_-])sk-(ant-|proj-)?[A-Za-z0-9_-]{32}'
)

# Prints "file:line" for each match. Returns 0 on a match, 1 on none, and
# exits if git grep itself fails, so that an error never counts as clean.
search() {
  local pattern="$1" out status=0
  shift
  out="$(git grep "$@" -nIE -e "$pattern" -- .)" || status=$?
  case "$status" in
    0) printf '%s\n' "$out" | cut -d: -f1,2 ;;
    1) return 1 ;;
    *) echo "secret scan: git grep failed with status $status" >&2; exit 2 ;;
  esac
}

repeat() {
  local out="" i
  for ((i = 0; i < $2; i++)); do out="$out$1"; done
  printf '%s' "$out"
}

self_test() {
  local dir i status failed=0
  dir="$(mktemp -d)"
  # shellcheck disable=SC2064
  trap "rm -rf '$dir'" EXIT
  cd "$dir"

  # The fabricated values are assembled here so that none is ever written in
  # the repository. Same order as PATTERNS.
  local samples=(
    "KEY=S$(repeat A 55)"
    "-----BEGIN $(printf 'RSA PRIVATE') KEY-----"
    "ghp_$(repeat a 36)"
    "github_pat_$(repeat a 60)"
    "AKIA$(repeat A 16)"
    "AIza$(repeat a 35)"
    "xoxb-$(repeat 1 24)"
    "sk-ant-$(repeat a 40)"
  )
  # A public key, a contract id and a transaction hash are not secrets.
  local harmless=(
    "G$(repeat A 55)"
    "C$(repeat S 55)"
    "$(repeat a 64)"
  )

  for i in "${!PATTERNS[@]}"; do
    printf '%s\n' "${samples[$i]}" >sample
    if ! search "${PATTERNS[$i]}" --no-index >/dev/null; then
      echo "self-test: no match for ${NAMES[$i]}" >&2
      failed=1
    fi
    printf '%s\n' "${harmless[@]}" >sample
    status=0
    search "${PATTERNS[$i]}" --no-index >/dev/null || status=$?
    if [ "$status" -eq 0 ]; then
      echo "self-test: false positive for ${NAMES[$i]}" >&2
      failed=1
    fi
  done

  [ "$failed" -eq 0 ] || exit 1
  echo "secret scan self-test: ${#PATTERNS[@]} patterns match"
}

scan() {
  cd "$(dirname "$0")/.."
  cd "$(git rev-parse --show-toplevel)"
  local i hits found=0
  for i in "${!PATTERNS[@]}"; do
    hits=""
    hits="$(search "${PATTERNS[$i]}")" || {
      status=$?
      [ "$status" -eq 1 ] || exit "$status"
    }
    if [ -n "$hits" ]; then
      echo "Possible ${NAMES[$i]} in:" >&2
      printf '%s\n' "$hits" >&2
      found=1
    fi
  done
  [ "$found" -eq 0 ] || exit 1
  echo "secret scan: no secrets found in tracked files"
}

case "${1:-}" in
  "") scan ;;
  --self-test) self_test ;;
  *) echo "usage: $0 [--self-test]" >&2; exit 2 ;;
esac
