#!/usr/bin/env bash
# Deploys a fresh instance of the test bond (contracts/bond) to Stellar testnet.
#
# Usage: scripts/deploy-bond.sh
#
# It signs as potosi-issuer alone. That account needs two signatures since
# 2026-12-31, so this fails: docs/running.md, "What stops working".
#
# Needs: the Stellar CLI, Rust with the wasm32v1-none target, curl, perl and
# shasum. Test identities are created by the CLI and stay in its own config
# directory; no secret is read, printed or written by this script.
#
# Progress goes to stderr. The only line on stdout is the new contract ID.
set -euo pipefail

# Testnet only. Drop any environment override that could point elsewhere.
unset STELLAR_RPC_URL STELLAR_RPC_HEADERS STELLAR_NETWORK_PASSPHRASE STELLAR_NETWORK
NETWORK=testnet
HORIZON=https://horizon-testnet.stellar.org
IDENTITIES=(potosi-issuer potosi-alice potosi-bob)
# 10,000 bonds with 7 decimals.
FAUCET_CAP=100000000000

ROOT=$(cd "$(dirname "$0")/.." && pwd)
WASM="$ROOT/contracts/bond/target/wasm32v1-none/release/potosi_bond.wasm"

log() { printf '%s\n' "$*" >&2; }

# Runs a command and kills it after the given number of seconds.
limit() { perl -e 'alarm shift; exec @ARGV or die "exec: $!\n"' "$@"; }

account_exists() {
  curl --silent --fail --max-time 30 --output /dev/null "$HORIZON/accounts/$1"
}

ensure_identity() {
  local name=$1 address attempt
  if ! address=$(stellar keys public-key "$name" 2>/dev/null); then
    log "Creating identity $name"
    limit 30 stellar keys generate "$name" >&2
    address=$(stellar keys public-key "$name")
  fi
  for attempt in 1 2 3 4 5; do
    if account_exists "$address"; then
      log "$name: $address"
      return 0
    fi
    log "Funding $name with Friendbot (attempt $attempt)"
    limit 90 stellar keys fund "$name" --network "$NETWORK" >&2 || true
    sleep 5
  done
  log "Could not fund $name ($address) on testnet"
  return 1
}

log "Building contracts/bond"
(cd "$ROOT/contracts/bond" && limit 600 stellar contract build >&2)
log "Wasm SHA-256: $(shasum -a 256 "$WASM" | cut -d ' ' -f 1)"

for identity in "${IDENTITIES[@]}"; do
  ensure_identity "$identity"
done

log "Deploying to $NETWORK"
# The build already optimizes, so deploy uploads exactly the file hashed above.
CONTRACT_ID=$(limit 300 stellar contract deploy \
  --wasm "$WASM" \
  --optimize=false \
  --source-account potosi-issuer \
  --network "$NETWORK" \
  -- \
  --issuer "$(stellar keys public-key potosi-issuer)" \
  --name "Potosi Test Bond" \
  --symbol TBOND \
  --auth_required false \
  --testnet true \
  --faucet_cap "$FAUCET_CAP")

printf '%s\n' "$CONTRACT_ID"
