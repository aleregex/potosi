#!/usr/bin/env bash
# Deploys three test oracles and a fresh instance of the price contract
# (contracts/price) to Stellar testnet.
#
# Usage: scripts/deploy-price.sh [--fresh] [--sources]
#
#   --fresh  deploy new instances even if deployments/testnet.json already
#            names a price contract or test oracles. Without it the script
#            refuses. A vault already deployed keeps using the old price
#            contract, so follow with scripts/deploy-vault.sh --fresh.
#   --sources  the identity potosi-sources is the admin of the test oracles,
#              instead of potosi-issuer. Also without asking, when the file
#              records that they already had an admin of their own. The price
#              contract takes other sources only five days after they are
#              announced, so this is the moment to choose.
#
# The test oracles are stand-ins written by us. No real oracle is involved.
#
# It signs as potosi-issuer alone. That account needs two signatures since
# 2026-12-31, so this fails: docs/running.md, "What stops working".
#
# Needs: the Stellar CLI, Rust with the wasm32v1-none target, node, curl, perl
# and shasum. Test identities are created by the CLI and stay in its own config
# directory; no secret is read, printed or written by this script.
#
# Progress goes to stderr. Stdout gets one "name contract-id" line per contract.
# The same public IDs are merged into deployments/testnet.json: every other
# entry of that file is kept.
set -euo pipefail

# Testnet only. Drop any environment override that could point elsewhere.
unset STELLAR_RPC_URL STELLAR_RPC_HEADERS STELLAR_NETWORK_PASSPHRASE STELLAR_NETWORK
NETWORK=testnet
HORIZON=https://horizon-testnet.stellar.org
ADMIN=potosi-issuer
REPORTER=potosi-reporter
SOURCES=potosi-issuer

# First official value: 1.0850000 dollars per bond, 7 decimals.
NAV=10850000
ASSET='{"Other":"TBOND"}'
# Default parameters, the same values as lib/potosi/params.ts.
PARAMS='{"ltv_fresh_bps":9000,"ltv_aged_bps":8000,"fresh_secs":43200,"aged_secs":259200,"pause_secs":345600,"max_deviation_bps":50,"accrual_rate_per_day":"800","accrual_cap_secs":604800,"oracle_max_age_secs":43200,"oracle_range_bps":500,"min_oracles":2,"max_nav_jump_bps":100,"min_report_gap_secs":3600}'

# The three test oracles: stands for, decimals, spread in basis points.
ORACLE_NAMES=(Reflector RedStone Chainlink)
ORACLE_DECIMALS=(7 8 14)
ORACLE_SPREADS=(-2 0 3)

ROOT=$(cd "$(dirname "$0")/.." && pwd)
ORACLE_WASM="$ROOT/contracts/test-oracle/target/wasm32v1-none/release/potosi_test_oracle.wasm"
PRICE_WASM="$ROOT/contracts/price/target/wasm32v1-none/release/potosi_price.wasm"
OUTPUT="$ROOT/deployments/testnet.json"

log() { printf '%s\n' "$*" >&2; }

# Runs a command and kills it after the given number of seconds.
limit() { perl -e 'alarm shift; exec @ARGV or die "exec: $!\n"' "$@"; }

FRESH=()
for argument in "$@"; do
  case "$argument" in
    --fresh) FRESH=(--fresh) ;;
    --sources) SOURCES=potosi-sources ;;
    *)
      log "deploy-price: unknown argument \"$argument\" (usage: scripts/deploy-price.sh [--fresh] [--sources])"
      exit 1
      ;;
  esac
done
if [[ -f $OUTPUT ]] && node -e 'process.exit(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).accounts?.sources ? 0 : 1)' "$OUTPUT"; then
  SOURCES=potosi-sources
fi
# Refuse before deploying anything, not after.
RECORD="$ROOT/scripts/lib/record-price.ts"
node "$RECORD" check "$OUTPUT" ${FRESH[@]+"${FRESH[@]}"}

trap 'log "Deployment failed. If a command timed out, testnet may not be answering."' ERR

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

# Close time of the latest ledger, in Unix seconds. The local clock is not used:
# the contract rejects a time in the future.
ledger_time() {
  local reply
  reply=$(curl --silent --show-error --fail --max-time 30 "$HORIZON/ledgers?order=desc&limit=1")
  node -e 'const r = JSON.parse(process.argv[1]);
    const t = Math.floor(Date.parse(r._embedded.records[0].closed_at) / 1000);
    if (!Number.isInteger(t)) process.exit(1);
    console.log(t);' "$reply"
}

deploy() {
  local wasm=$1
  shift
  # The build already optimizes, so deploy uploads exactly the file built.
  limit 300 stellar contract deploy \
    --wasm "$wasm" \
    --optimize=false \
    --source-account "$ADMIN" \
    --network "$NETWORK" \
    -- "$@"
}

log "Building contracts/test-oracle and contracts/price"
(cd "$ROOT/contracts/test-oracle" && limit 600 stellar contract build >&2)
(cd "$ROOT/contracts/price" && limit 600 stellar contract build >&2)
ORACLE_HASH=$(shasum -a 256 "$ORACLE_WASM" | cut -d ' ' -f 1)
PRICE_HASH=$(shasum -a 256 "$PRICE_WASM" | cut -d ' ' -f 1)
log "Test oracle Wasm SHA-256: $ORACLE_HASH"
log "Price Wasm SHA-256: $PRICE_HASH"

ensure_identity "$ADMIN"
ensure_identity "$REPORTER"
ensure_identity "$SOURCES"
ADMIN_ADDRESS=$(stellar keys public-key "$ADMIN")
REPORTER_ADDRESS=$(stellar keys public-key "$REPORTER")
SOURCES_ADDRESS=$(stellar keys public-key "$SOURCES")
# Only recorded when it is another account: report-nav.ts then signs with it.
SOURCES_ENTRY=""
[[ $SOURCES == "$ADMIN" ]] || SOURCES_ENTRY="\"sources\": \"$SOURCES_ADDRESS\","

ORACLE_IDS=()
for i in 0 1 2; do
  name=${ORACLE_NAMES[$i]}
  decimals=${ORACLE_DECIMALS[$i]}
  log "Deploying the test oracle that stands in for $name ($decimals decimals)"
  id=$(deploy "$ORACLE_WASM" --admin "$SOURCES_ADDRESS" --decimals "$decimals")
  ORACLE_IDS+=("$id")

  # Rescaled from 7 decimals, then moved by the spread.
  price=$((NAV * 10 ** (decimals - 7) * (10000 + ORACLE_SPREADS[i]) / 10000))
  now=$(ledger_time)
  log "Setting $name stand-in to $price at $now"
  limit 180 stellar contract invoke --id "$id" --source-account "$SOURCES" --network "$NETWORK" \
    -- set_price --price "$price" --timestamp "$now" >&2
done

log "Deploying the price contract"
now=$(ledger_time)
PRICE_ID=$(deploy "$PRICE_WASM" \
  --admin "$ADMIN_ADDRESS" \
  --reporter "$REPORTER_ADDRESS" \
  --params "$PARAMS" \
  --oracles "[\"${ORACLE_IDS[0]}\",\"${ORACLE_IDS[1]}\",\"${ORACLE_IDS[2]}\"]" \
  --asset "$ASSET" \
  --nav "$NAV" \
  --timestamp "$now")

node "$RECORD" merge "$OUTPUT" ${FRESH[@]+"${FRESH[@]}"} <<JSON
{
  "network": "testnet",
  "accounts": {
    "admin": "$ADMIN_ADDRESS",
    $SOURCES_ENTRY
    "reporter": "$REPORTER_ADDRESS"
  },
  "price": {
    "contractId": "$PRICE_ID",
    "wasmSha256": "$PRICE_HASH",
    "asset": $ASSET
  },
  "testOracles": [
    { "standsFor": "${ORACLE_NAMES[0]}", "contractId": "${ORACLE_IDS[0]}", "decimals": ${ORACLE_DECIMALS[0]}, "spreadBps": ${ORACLE_SPREADS[0]} },
    { "standsFor": "${ORACLE_NAMES[1]}", "contractId": "${ORACLE_IDS[1]}", "decimals": ${ORACLE_DECIMALS[1]}, "spreadBps": ${ORACLE_SPREADS[1]} },
    { "standsFor": "${ORACLE_NAMES[2]}", "contractId": "${ORACLE_IDS[2]}", "decimals": ${ORACLE_DECIMALS[2]}, "spreadBps": ${ORACLE_SPREADS[2]} }
  ]
}
JSON
log "Recorded in $OUTPUT"

printf 'price %s\n' "$PRICE_ID"
for i in 0 1 2; do
  printf 'test-oracle-%s %s\n' "${ORACLE_NAMES[$i]}" "${ORACLE_IDS[$i]}"
done
