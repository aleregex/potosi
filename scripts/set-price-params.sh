#!/usr/bin/env bash
# Sets the accrual rate and the least time between reports of the price contract
# already deployed on Stellar testnet. Every other parameter is sent back as the
# contract holds it. The first price contract has no least time between reports:
# there the script only sets the rate, and says so.
#
# Usage: scripts/set-price-params.sh [--send]
#
#   (nothing)  print the current parameters, the new ones and the transaction,
#              and simulate it. Nothing is signed or sent.
#   --send     sign with the identity potosi-issuer, the contract's admin, send,
#              read the parameters back and record the transaction in
#              deployments/testnet.json
#
# Only for the contracts deployed before docs/release.md. Later ones have no
# set_params: a change is proposed and takes effect five days later.
#
# When the contract already has both, it says so and sends nothing.
#
# Needs: the Stellar CLI with the identity potosi-issuer, node and perl. The CLI
# signs by identity name; no secret is read, printed or written by this script.
set -euo pipefail

# Testnet only. Drop any environment override that could point elsewhere.
unset STELLAR_RPC_URL STELLAR_RPC_HEADERS STELLAR_NETWORK_PASSPHRASE STELLAR_NETWORK
NETWORK=testnet
ADMIN=potosi-issuer

# 0.0000800 per day with 7 decimals, the same value as lib/potosi/params.ts.
ACCRUAL_RATE_PER_DAY=800
# One hour, the same value as lib/potosi/params.ts.
MIN_REPORT_GAP_SECS=3600

ROOT=$(cd "$(dirname "$0")/.." && pwd)
DEPLOYMENT="$ROOT/deployments/testnet.json"

log() { printf '%s\n' "$*" >&2; }
die() {
  log "set-price-params: $*"
  exit 1
}
# Runs a command and kills it after the given number of seconds.
limit() { perl -e 'alarm shift; exec @ARGV or die "exec: $!\n"' "$@"; }

SEND=0
case "${1-}" in
  "") ;;
  --send) SEND=1 ;;
  *) die "unknown argument \"$1\" (usage: scripts/set-price-params.sh [--send])" ;;
esac

PRICE_ID=$(node -e '
  const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
  if (d.network !== "testnet") throw new Error("the deployment file is not for testnet");
  if (d.release) throw new Error("these contracts take a change of rules in two steps: propose_rules, then five days (docs/price.md)");
  console.log(d.price.contractId);' "$DEPLOYMENT")

call() {
  local send=$1
  shift
  limit 180 stellar contract invoke --id "$PRICE_ID" --source-account "$ADMIN" \
    --network "$NETWORK" "$send" -- "$@"
}

CURRENT=$(call --send=no params)
# The current parameters with only those two replaced. A contract without the
# second one would refuse it.
NEW=$(node -e '
  const params = JSON.parse(process.argv[1]);
  if (!("accrual_rate_per_day" in params)) throw new Error("no accrual_rate_per_day in params()");
  const gap = "min_report_gap_secs" in params ? { min_report_gap_secs: Number(process.argv[3]) } : {};
  console.log(JSON.stringify({ ...params, accrual_rate_per_day: process.argv[2], ...gap }));' \
  "$CURRENT" "$ACCRUAL_RATE_PER_DAY" "$MIN_REPORT_GAP_SECS")

log "Price contract $PRICE_ID on $NETWORK"
log "Current: $CURRENT"
log "New:     $NEW"
if [[ $CURRENT != *min_report_gap_secs* ]]; then
  log "This contract has no least time between reports. It needs a new deployment (docs/price.md)."
fi
if [[ $CURRENT == "$NEW" ]]; then
  log "The contract already has these parameters. Nothing to send."
  exit 0
fi

log "Transaction: set_params(new parameters), signed by $ADMIN ($(stellar keys public-key "$ADMIN"))"
log "Unsigned envelope: $(call --build-only set_params --params "$NEW")"
call --send=no set_params --params "$NEW" >/dev/null
log "The simulation succeeded."
if [[ $SEND == 0 ]]; then
  log "Nothing was sent. Run again with --send to send it."
  exit 0
fi

# The price reporter uses the same account, so a rejected sequence number
# (nothing was applied) is retried.
ERRORS=$(mktemp)
trap 'rm -f "$ERRORS"' EXIT
for attempt in 1 2 3 4; do
  status=0
  call --send=yes set_params --params "$NEW" 2>"$ERRORS" || status=$?
  if [[ $status == 0 ]] || ! grep -qi 'TxBadSeq' "$ERRORS"; then
    break
  fi
  log "Sequence number taken by another transaction, retrying (attempt $attempt)"
  sleep 7
done
if [[ $status != 0 ]]; then
  cat "$ERRORS" >&2
  die "set_params failed"
fi
HASH=$(sed -nE 's/.*Signing transaction: ([0-9a-f]{64}).*/\1/p' "$ERRORS" | tail -1)
[[ -n $HASH ]] || die "sent, but the CLI printed no transaction hash: $(cat "$ERRORS")"
log "Sent: $HASH"

AFTER=$(call --send=no params)
log "Read back: $AFTER"
[[ $AFTER == "$NEW" ]] || die "the contract does not hold the parameters that were sent"

node -e '
  const fs = require("fs");
  const [file, hash] = process.argv.slice(1);
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  d.price.transactions = { ...d.price.transactions, setParams: hash };
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(d, null, 2)}\n`);
  fs.renameSync(`${file}.tmp`, file);' "$DEPLOYMENT" "$HASH"
log "Recorded in $DEPLOYMENT"
printf 'set-params %s\n' "$HASH"
