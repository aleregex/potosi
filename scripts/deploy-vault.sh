#!/usr/bin/env bash
# Deploys PTSI (contracts/ptsi) and the vault (contracts/vault) to Stellar
# testnet, wired to the test bond and price contract already recorded in
# deployments/testnet.json, and names the vault in PTSI.
#
# Usage: scripts/deploy-vault.sh [--fresh]
#
#   --fresh  deploy new instances even if deployments/testnet.json already
#            names a PTSI and a vault. Without it the script refuses.
#
# A vault can only be named in PTSI once, so both are always deployed together.
# The pair a --fresh run replaces stays listed under superseded.contracts.
#
# It signs as potosi-issuer alone. That account needs two signatures since
# 2026-12-31, so this fails: docs/running.md, "What stops working".
#
# Needs: the Stellar CLI, Rust with the wasm32v1-none target, node, curl, perl
# and shasum. Test identities are created by the CLI and stay in its own config
# directory; no secret is read, printed or written by this script.
#
# Progress and transaction hashes go to stderr. Stdout gets one
# "name contract-id" line per contract.
set -euo pipefail

# Testnet only. Drop any environment override that could point elsewhere.
unset STELLAR_RPC_URL STELLAR_RPC_HEADERS STELLAR_NETWORK_PASSPHRASE STELLAR_NETWORK
NETWORK=testnet
HORIZON=https://horizon-testnet.stellar.org
ADMIN=potosi-issuer

# Amounts have 7 decimals: 100,000 PTSI per account, 10,000,000 PTSI in total.
CONFIG='{"account_cap":"1000000000000","total_cap":"100000000000000","sell_fee_bps":20,"redeem_fee_bps":10,"redeem_from_min_ltv_bps":8000,"close_ltv_bps":9200,"close_bonus_bps":200,"close_delay_secs":86400}'

ROOT=$(cd "$(dirname "$0")/.." && pwd)
DEPLOYMENT="$ROOT/deployments/testnet.json"

log() { printf '%s\n' "$*" >&2; }
die() {
  log "deploy-vault: $*"
  exit 1
}

# Runs a command and kills it after the given number of seconds.
limit() { perl -e 'alarm shift; exec @ARGV or die "exec: $!\n"' "$@"; }

trap 'log "deploy-vault failed. If a command timed out, testnet may not be answering."' ERR

FRESH=0
case "${1-}" in
  "") ;;
  --fresh) FRESH=1 ;;
  *) die "unknown argument \"$1\" (usage: scripts/deploy-vault.sh [--fresh])" ;;
esac

# Prints a value of deployments/testnet.json, or nothing.
recorded() {
  node -e 'const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const v = process.argv[2].split(".").reduce((o, k) => o?.[k], d);
    if (v !== undefined) console.log(v);' "$DEPLOYMENT" "$1"
}

[[ -f $DEPLOYMENT ]] || die "$DEPLOYMENT is missing: run scripts/deploy-price.sh first"
[[ $(recorded network) == "$NETWORK" ]] || die "$DEPLOYMENT is not for testnet"
BOND_ID=$(recorded bond.contractId)
PRICE_ID=$(recorded price.contractId)
[[ -n $BOND_ID ]] || die "no bond entry in $DEPLOYMENT: run scripts/deploy-bond.sh and record it"
[[ -n $PRICE_ID ]] || die "no price entry in $DEPLOYMENT: run scripts/deploy-price.sh first"
if [[ $FRESH == 0 && -n "$(recorded ptsi.contractId)$(recorded vault.contractId)" ]]; then
  die "$DEPLOYMENT already names a PTSI or a vault. Not overwriting it; use --fresh for new instances."
fi

wasm() { printf '%s' "$ROOT/contracts/$1/target/wasm32v1-none/release/potosi_$1.wasm"; }
sha256() { shasum -a 256 "$1" | cut -d ' ' -f 1; }

# The vault's build reads the other three, so the order matters.
for crate in bond price ptsi vault; do
  log "Building contracts/$crate"
  (cd "$ROOT/contracts/$crate" && limit 900 stellar contract build >&2)
done
PTSI_HASH=$(sha256 "$(wasm ptsi)")
VAULT_HASH=$(sha256 "$(wasm vault)")
log "PTSI Wasm SHA-256: $PTSI_HASH"
log "Vault Wasm SHA-256: $VAULT_HASH"

network_hash() {
  limit 60 stellar contract info hash --contract-id "$1" --network "$NETWORK"
}
[[ $(network_hash "$BOND_ID") == "$(recorded bond.wasmSha256)" ]] ||
  die "the bond on testnet does not run the Wasm recorded in $DEPLOYMENT"
# A bond without it would deploy and then refuse every deposit.
BOND_INTERFACE=$(limit 60 stellar contract info interface --contract-id "$BOND_ID" --network "$NETWORK")
[[ $BOND_INTERFACE == *"fn authorized("* ]] ||
  die "the recorded bond has no authorized(), which the vault asks: run scripts/deploy-bond.sh and record the new bond"
[[ $(network_hash "$PRICE_ID") == "$(recorded price.wasmSha256)" ]] ||
  die "the price contract on testnet does not run the Wasm recorded in $DEPLOYMENT"

ADMIN_ADDRESS=$(stellar keys public-key "$ADMIN") ||
  die "no identity $ADMIN: it is the admin of the bond and the price contract"
curl --silent --fail --max-time 30 --output /dev/null "$HORIZON/accounts/$ADMIN_ADDRESS" ||
  die "Horizon did not confirm that $ADMIN ($ADMIN_ADDRESS) exists on testnet"

# Runs a transaction as the admin. The price reporter may use the same account,
# so a rejected sequence number (nothing was applied) is retried.
submit() {
  local attempt status errors
  errors=$(mktemp)
  for attempt in 1 2 3 4; do
    status=0
    limit 300 "$@" 2>"$errors" || status=$?
    cat "$errors" >&2
    if [[ $status == 0 ]] || ! grep -qi 'TxBadSeq' "$errors"; then
      break
    fi
    log "Sequence number taken by another transaction, retrying (attempt $attempt)"
    sleep 7
  done
  rm -f "$errors"
  return "$status"
}

deploy() {
  local file=$1
  shift
  # The build already optimizes, so deploy uploads exactly the file hashed above.
  submit stellar contract deploy --wasm "$file" --optimize=false \
    --source-account "$ADMIN" --network "$NETWORK" -- "$@"
}

view() {
  local id=$1
  shift
  limit 120 stellar contract invoke --id "$id" --source-account "$ADMIN" \
    --network "$NETWORK" --send=no -- "$@"
}

log "Deploying PTSI"
PTSI_ID=$(deploy "$(wasm ptsi)" --admin "$ADMIN_ADDRESS")
log "PTSI: $PTSI_ID"

log "Deploying the vault"
VAULT_ID=$(deploy "$(wasm vault)" --admin "$ADMIN_ADDRESS" --bond "$BOND_ID" \
  --ptsi "$PTSI_ID" --price "$PRICE_ID" --config "$CONFIG")
log "Vault: $VAULT_ID"

log "Naming the vault in PTSI"
submit stellar contract invoke --id "$PTSI_ID" --source-account "$ADMIN" \
  --network "$NETWORK" -- set_vault --vault "$VAULT_ID" >&2

log "Verifying"
[[ $(network_hash "$PTSI_ID") == "$PTSI_HASH" ]] || die "PTSI Wasm hash differs from the built file"
[[ $(network_hash "$VAULT_ID") == "$VAULT_HASH" ]] || die "vault Wasm hash differs from the built file"
CONTRACTS=$(view "$VAULT_ID" contracts)
FOUND_CONFIG=$(view "$VAULT_ID" config)
NAMED=$(view "$PTSI_ID" vault)
log "vault.contracts() = $CONTRACTS"
log "vault.config()    = $FOUND_CONFIG"
log "ptsi.vault()      = $NAMED"
node -e 'const [contracts, found, named, config, bond, ptsi, price, vault] = process.argv.slice(1);
  const sorted = (o) => JSON.stringify(Object.entries(o).map(([k, v]) => [k, String(v)]).sort());
  const same = sorted(JSON.parse(contracts)) === sorted({ bond, ptsi, price })
    && sorted(JSON.parse(found)) === sorted(JSON.parse(config))
    && JSON.parse(named) === vault;
  process.exit(same ? 0 : 1);' \
  "$CONTRACTS" "$FOUND_CONFIG" "$NAMED" "$CONFIG" "$BOND_ID" "$PTSI_ID" "$PRICE_ID" "$VAULT_ID" ||
  die "the deployed contracts do not answer what was passed to them"

node -e 'const fs = require("fs");
  const [file, ptsiId, ptsiHash, vaultId, vaultHash] = process.argv.slice(1);
  const d = JSON.parse(fs.readFileSync(file, "utf8"));
  if (d.ptsi || d.vault) {
    d.superseded = { ...d.superseded };
    d.superseded.contracts = [...(d.superseded.contracts ?? []), { ptsi: d.ptsi, vault: d.vault }];
  }
  d.ptsi = { contractId: ptsiId, wasmSha256: ptsiHash };
  d.vault = { contractId: vaultId, wasmSha256: vaultHash };
  // The app reads this to know at which prices these contracts sell and redeem.
  d.release = "delays-and-bounds";
  fs.writeFileSync(file, JSON.stringify(d, null, 2) + "\n");' \
  "$DEPLOYMENT" "$PTSI_ID" "$PTSI_HASH" "$VAULT_ID" "$VAULT_HASH"
log "Recorded in $DEPLOYMENT"

printf 'ptsi %s\n' "$PTSI_ID"
printf 'vault %s\n' "$VAULT_ID"
