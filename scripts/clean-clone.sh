#!/usr/bin/env bash
#
# The fresh machine rehearsal: clones the repository into a new temporary
# directory, runs what a person who just cloned it would run, and writes what
# happened to docs/evidence/clean-clone.md.
#
# Usage: pnpm rehearse [options]
#   --repo <path or URL>  what to clone (default: this repository)
#   --ref <ref>           commit, branch or tag to check out (default: HEAD)
#   --node-bin <dir>      a Node.js bin directory; repeat for one run per version
#                         (default: the newest 22 and 24 found under nvm, else PATH)
#   --docker <image>      run inside a new container of this image (needs git, node, corepack)
#   --out <file>          where the report goes (default: docs/evidence/clean-clone.md)
#   --keep                do not delete the temporary clone
#
# Nothing of this checkout is reused: not node_modules, .next, .env, the pnpm
# store or the Cargo target directory. Two caches of the machine are: Playwright's
# browsers and Cargo's downloaded crates. No step sends a testnet transaction.
#
# Exit status: 0 when every step that ran passed, 1 when one failed, 2 for wrong
# arguments or a clone that could not be made.

set -u

ROOT=$(cd "$(dirname "$0")/.." && pwd -P)
SELF=$ROOT/scripts/clean-clone.sh
TAIL_LINES=6

usage() { sed -n '/^# Usage:/,/^#   --keep/p' "$SELF" | sed 's/^# \{0,1\}//'; }
die() { echo "rehearse: $1" >&2; exit 2; }

repo=
ref=HEAD
out=$ROOT/docs/evidence/clean-clone.md
keep=0
image=
node_bins=()

while [ $# -gt 0 ]; do
  case $1 in
    --) shift; continue ;;
    --keep) keep=1; shift; continue ;;
    -h | --help) usage; exit 0 ;;
    --repo | --ref | --node-bin | --out | --docker) [ $# -ge 2 ] || die "$1 needs a value" ;;
    *) usage >&2; die "unknown argument $1" ;;
  esac
  case $1 in
    --repo) repo=$2 ;;
    --ref) ref=$2 ;;
    --node-bin)
      [ -x "$2/node" ] || die "no node in $2"
      node_bins+=("$(cd "$2" && pwd -P)")
      ;;
    --out) case $2 in /*) out=$2 ;; *) out=$PWD/$2 ;; esac ;;
    --docker) image=$2 ;;
  esac
  shift 2
done

# A local repository is read through its git directory, which works from a
# worktree too and leaves every untracked file (.env among them) behind.
local_git=
if [ -z "$repo" ] || [ -d "$repo" ]; then
  source_dir=${repo:-$ROOT}
  local_git=$(cd "$source_dir" && cd "$(git rev-parse --git-common-dir)" && pwd -P) ||
    die "$source_dir is not a git repository"
  # Resolved here: HEAD means the HEAD of that checkout, not of the main one.
  commit=$(git -C "$source_dir" rev-parse --verify --quiet "$ref^{commit}") || die "no commit $ref"
  repo=$local_git
  ref=$commit
  origin_label="a local repository"
else
  origin_label=$repo
fi

if [ -n "$image" ]; then
  [ -n "$local_git" ] || die "--docker clones a local repository"
  [ ${#node_bins[@]} -eq 0 ] || die "--docker uses the Node of the image, not --node-bin"
  docker info >/dev/null 2>&1 || die "the Docker daemon is not running"
  mkdir -p "$(dirname "$out")"
  exec docker run --rm --init \
    -v "$local_git:/source.git:ro" \
    -v "$SELF:/rehearse/scripts/clean-clone.sh:ro" \
    -v "$(cd "$(dirname "$out")" && pwd -P):/out" \
    -e REHEARSE_IMAGE="$image" -e COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    "$image" bash -c \
    'git config --global --add safe.directory /source.git && corepack enable &&
     exec bash /rehearse/scripts/clean-clone.sh --repo /source.git --ref "$1" --out "/out/$2"' \
    rehearse "$ref" "$(basename "$out")"
fi

# `pnpm rehearse` puts this checkout's node_modules/.bin on PATH and its own
# settings in the environment. Neither may reach the clone.
clean_path=
old_ifs=$IFS
IFS=:
for entry in $PATH; do
  case $entry in
    */node_modules/*) ;;
    *) clean_path=${clean_path:+$clean_path:}$entry ;;
  esac
done
IFS=$old_ifs
PATH=$clean_path
for name in $(env | sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p'); do
  case $name in
    npm_* | POTOSI_* | NEXT_PUBLIC_* | X402_* | STELLAR_* | E2E_* | NODE_OPTIONS | NODE_PATH | INIT_CWD | CI) unset "$name" ;;
  esac
done

if [ ${#node_bins[@]} -eq 0 ]; then
  for major in 22 24; do
    found=$(ls -d "${NVM_DIR:-$HOME/.nvm}/versions/node/v$major".*/bin 2>/dev/null | sort -t. -k2,2n -k3,3n | tail -1)
    [ -n "$found" ] && node_bins+=("$found")
  done
fi
if [ ${#node_bins[@]} -eq 0 ]; then
  command -v node >/dev/null || die "no node on PATH: pass --node-bin"
  node_bins+=("$(dirname "$(command -v node)")")
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/potosi-rehearsal.XXXXXX") || die "no temporary directory"
work=$(cd "$work" && pwd -P)
cleanup() {
  if [ "$keep" = 1 ]; then
    echo "rehearse: kept $work"
  else
    rm -rf "$work"
  fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP

report=$work/report.md
skipped=$work/skipped.txt
: >"$report"
: >"$skipped"
failures=0
passes=0
commit_line=
started=$(date +%s)
base_path=$PATH

seconds() {
  if [ "$1" -lt 60 ]; then echo "$1 s"; else echo "$(($1 / 60)) min $(($1 % 60)) s"; fi
}

# Output as it goes into the report: no colors, and no paths of this machine.
scrub() {
  sed -e $'s/\033\\[[0-9;?]*[A-Za-z]//g' -e $'s/\r//g' \
    -e "s|$work|<tmp>|g" -e "s|$ROOT|<checkout>|g" -e "s|$HOME|~|g"
}

tool() {
  local line
  line=$("$@" 2>/dev/null | head -1)
  echo "${line:-not found}"
}

skip() {
  echo "- Node $version_name: \`$1\` was not run: $2." >>"$skipped"
  echo "| \`$1\` | skipped | | |" >>"$table"
  echo "--- skipped $1: $2"
}

# Runs one step in the clone and records it.
step() {
  local log begin code took
  log=$work/step.log
  echo "--- Node $version_name: $*"
  begin=$(date +%s)
  (cd "$clone" && "$@") </dev/null >"$log" 2>&1
  code=$?
  took=$(($(date +%s) - begin))
  if [ $code -eq 0 ]; then
    passes=$((passes + 1))
    echo "| \`$*\` | pass | $code | $(seconds $took) |" >>"$table"
  else
    failures=$((failures + 1))
    echo "| \`$*\` | **FAIL** | $code | $(seconds $took) |" >>"$table"
    tail -40 "$log"
  fi
  {
    echo "\`$*\` (exit $code)"
    echo
    echo '```text'
    # A failure keeps more, so that the report says why.
    scrub <"$log" | grep -v '^[[:space:]]*$' | tail -$([ $code -eq 0 ] && echo $TAIL_LINES || echo 40) | cut -c1-200
    echo '```'
    echo
  } >>"$tails"
  echo "    exit $code, $(seconds $took)"
  return $code
}

has_network() {
  node -e 'fetch("https://horizon-testnet.stellar.org",{signal:AbortSignal.timeout(10000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))'
}

# The first free port from $1, so that no other server is taken for the app.
free_port() {
  node -e '
    const net = require("net");
    const tryPort = (port) => {
      const server = net.createServer();
      server.once("error", () => tryPort(port + 1));
      server.listen(port, () => server.close(() => console.log(port)));
    };
    tryPort(Number(process.argv[1]));' "$1"
}

has_script() {
  (cd "$clone" && node -e 'process.exit(require("./package.json").scripts[process.argv[1]]?0:1)' "$1")
}

index=0
for bin in "${node_bins[@]}"; do
  index=$((index + 1))
  PATH=$bin:$base_path
  version_name=$(node -p 'process.versions.node') || die "node in $bin does not run"
  run=$work/run$index
  clone=$run/potosi
  table=$run/table.md
  tails=$run/tails.md
  mkdir -p "$run"
  : >"$table"
  : >"$tails"

  echo "=== Node $version_name"
  git clone --quiet --no-local "$repo" "$clone" || die "git clone failed"
  git -C "$clone" checkout --quiet --detach "$ref" 2>/dev/null ||
    git -C "$clone" checkout --quiet --detach "origin/$ref" || die "no commit $ref in the clone"
  commit_line=$(git -C "$clone" log -1 --format='%H %s')

  # A store of its own: every package is downloaded again, as on a new machine.
  export npm_config_store_dir=$run/pnpm-store
  pnpm_version=$(cd "$clone" && tool pnpm --version)

  if step pnpm install --frozen-lockfile; then
    step pnpm lint
    step pnpm typecheck
    step pnpm test
    step pnpm build
    if [ -n "${REHEARSE_IMAGE:-}" ]; then
      # A bare image also lacks the system libraries of the browser.
      step pnpm exec playwright install --with-deps chromium
    else
      step pnpm exec playwright install chromium
    fi
    export E2E_PORT=$(free_port 3199)
    export E2E_SPONSOR_PORT=$(free_port 3287)
    step pnpm test:e2e
    unset E2E_PORT E2E_SPONSOR_PORT
    step pnpm demo --check --no-testnet

    if ! command -v stellar >/dev/null; then
      skip "pnpm proof" "the stellar CLI is not installed"
    elif ! has_network; then
      skip "pnpm proof" "Stellar testnet (Horizon) did not answer"
    else
      step pnpm proof
    fi

    if ! has_script test:contracts; then
      skip "pnpm test:contracts" "package.json has no such script at this commit"
    elif ! command -v cargo >/dev/null; then
      skip "pnpm test:contracts" "cargo is not installed"
    else
      step pnpm test:contracts
    fi
  else
    skip "every later step" "the install failed"
  fi

  {
    echo "## Node $version_name"
    echo
    echo "pnpm $pnpm_version"
    echo
    echo "| Command | Result | Exit | Time |"
    echo "|---|---|---:|---:|"
    cat "$table"
    echo
    echo "<details><summary>Last lines of each step</summary>"
    echo
    cat "$tails"
    echo "</details>"
    echo
  } >>"$report"
done
PATH=${node_bins[0]}:$base_path

if [ -n "${REHEARSE_IMAGE:-}" ]; then
  where="Run in a new container of the image \`$REHEARSE_IMAGE\`."
elif docker info >/dev/null 2>&1; then
  where="Run on the host in a fresh clone, not in a container (\`--docker <image>\` was not passed)."
else
  where="Run on the host in a fresh clone, not in a container (no Docker daemon was running)."
fi
os=$(uname -srm)
command -v sw_vers >/dev/null && os="macOS $(sw_vers -productVersion), $os"
[ -r /etc/os-release ] && os="$(. /etc/os-release && echo "$PRETTY_NAME"), $os"

mkdir -p "$(dirname "$out")"
{
  echo "# Clean clone rehearsal"
  echo
  echo "Written by [\`scripts/clean-clone.sh\`](../../scripts/clean-clone.sh) (\`pnpm rehearse\`). Do not edit."
  echo
  if [ $failures -eq 0 ]; then
    echo "**Result: all $passes steps that ran passed.**"
  else
    echo "**Result: $failures of $((passes + failures)) steps failed.**"
  fi
  echo
  echo "$where"
  echo
  echo "| | |"
  echo "|---|---|"
  echo "| Date | $(date -u '+%Y-%m-%d %H:%M UTC') |"
  echo "| Commit | \`${commit_line%% *}\` ${commit_line#* } |"
  echo "| Cloned from | $origin_label |"
  echo "| OS | $os |"
  echo "| git | $(tool git --version) |"
  echo "| stellar CLI | $(tool stellar --version) |"
  echo "| cargo | $(tool cargo --version) |"
  echo "| Total time | $(seconds $(($(date +%s) - started))) |"
  echo
  echo "## Skipped"
  echo
  if [ -s "$skipped" ]; then cat "$skipped"; else echo "Nothing."; fi
  echo
  echo "Never part of this rehearsal: commands that send testnet transactions (\`pnpm demo\` with"
  echo "testnet, \`pnpm break-it\`, \`pnpm test:e2e:testnet\` and the other scripts that sign)."
  echo
  echo "Reused from the machine: Playwright's browser cache and Cargo's downloaded crates. The clone,"
  echo "\`node_modules\`, the pnpm store and all build output were new for each Node version."
  echo
  cat "$report"
} | scrub >"$out"

echo "rehearse: $passes passed, $failures failed; report in $out"
[ $failures -eq 0 ]
