# Publishing the contracts: registry and verified source

**Nothing described here has been done.** No contract of Potosí is in a registry, and none shows as verified. This page says what each thing means, what it needs and what it would publish. Read on 2026-12-24.

They are two different things:

| | Says | Kept in |
|---|---|---|
| Verified source | This Wasm was built from this commit of this repository | A signed statement on GitHub, and a line of metadata in the Wasm |
| Stellar Registry | This name and version is this Wasm, and this name is this contract | A contract on the network |

Neither says that the code is safe.

## Verified source

From Stellar's guide, [Verify a deployed contract](https://developers.stellar.org/docs/build/guides/conventions/verify-deployed-contract), which follows SEP-55, still a draft.

**How it works.** A GitHub workflow builds the contract, writes the repository's name into the Wasm as `source_repo`, and asks GitHub to sign a statement that this file came from that commit. An explorer reads `source_repo` from the contract and looks for GitHub's statement about its hash.

**Our contracts cannot get it as they are.** They were built on a computer, without `source_repo`:

```
$ stellar contract info build --id CCKHGRVGSRCVIDKZ4GKOGLFJCTH32WXMXMUC5HSJVZTQZ7NBYZYLHWC2 --network testnet
❌ error: 'source_repo' meta entry is not stored in the contract
```

Adding it changes the hash, and the contracts have no upgrade function. It takes new contracts. The vault fixes the addresses of the other three when it is created, and PTSI accepts one vault, so it means all four again.

**Steps, for a new deployment:**

1. Keep the repository public, as it is now. Statements about a private repository are not visible to others.
2. Add a workflow, run by a version tag, with the permissions `id-token: write`, `contents: write` and `attestations: write`. For each contract it runs:

   ```bash
   stellar contract build --meta source_repo=github:<owner>/<repo>
   ```

   and then the action `actions/attest-build-provenance@v1` on the Wasm, and keeps the file in the release.
3. Download the files of that release and check them:

   ```bash
   gh attestation verify <file.wasm> --repo <owner>/<repo>
   ```

4. Deploy **those** files, not a new local build. A build on another machine can give another hash; our vault does ([security.md](security.md#reproducible-builds)).

   ```bash
   stellar contract upload --wasm <file.wasm> --source <identity> --network testnet
   stellar contract deploy --wasm-hash <hash> --source <identity> --network testnet -- <constructor arguments>
   ```

5. Check the result:

   ```bash
   stellar contract info build --id <contract> --network testnet
   ```

- **Key:** a funded testnet identity, for step 4 only. GitHub signs the statement, with no key of ours.
- **Testnet:** yes.

The guide also describes SEP-58, another draft, in which anyone repeats the build in a fixed container image. Its commands (`stellar contract build archive`, `stellar contract build --image`) are not in CLI 26.1.0, the version used here. The guide uses 30.1.0.

## Stellar Registry

The [Stellar Registry CLI](https://github.com/stellar-registry/cli) is a plugin on Stellar's [plugin list](https://developers.stellar.org/docs/tools/cli/plugins-list), which says that its plugins are made by the community and should be reviewed with care. The commands below are from the documentation of version 0.3.3. **The plugin was not installed and none of them was run.** Check each with `--help` first.

```bash
cargo install --locked stellar-registry-cli
```

**Names.** A plain name, like `potosi-vault`, belongs to the managed registry, and a manager has to approve it. A name that starts with `unverified/` is open to anyone. Names have up to 64 letters, digits, `-` or `_`, and start with a letter.

**What it would publish**, all on testnet:

| Name | Version | Wasm | Contract |
|---|---|---|---|
| `unverified/potosi-bond` | 0.1.0 | `d5f1516883b44e6a4989060961d1e1b3fd8852cebc848e0983c35d6dc865e038` | `CBRAZJWC3OQOLPF32WZXT77VLOSPDPVX5F5GMCAJEPLR3NSFEPNG3BCI` |
| `unverified/potosi-price` | 0.1.0 | `9a05454f6da22c7fc356b1759584385ea493f56f5606a56bb9bec584a5b7a0ec` | `CBVAOGRWLH4F3FE6AJAB6ZMBV2NZTY7BLFWQHPLFRZXXLTMSQGGSLPOX` |
| `unverified/potosi-ptsi` | 0.1.0 | `0233fab84dd40c9033bc36044839109a1b8972ae8e64c3336e78f3d7b9b77c72` | `CAVP4LEDUAKR6LBU7QCXATNK5S7HAULUI5JNIGLGZP3IRUUYMBB5HDDF` |
| `unverified/potosi-vault` | 0.1.0 | `57aacd47b99acf2fbd697d75880bcaeb59103e3dd962af85e9fe6b1896af3137` | `CCKHGRVGSRCVIDKZ4GKOGLFJCTH32WXMXMUC5HSJVZTQZ7NBYZYLHWC2` |

The names are proposals. Whether they are free was not checked. The test oracle is a stand-in, so there is no reason to publish it.

**Steps, for each row.** Both commands take `--dry-run`. Run that first.

1. Publish the Wasm that is already on the network, by its hash:

   ```bash
   stellar registry publish-hash --wasm-hash <hash> --wasm-name unverified/potosi-vault --version 0.1.0 \
     --source <identity> --network testnet --dry-run
   ```

2. Give the deployed contract its name:

   ```bash
   stellar registry register-contract --contract-name unverified/potosi-vault --contract-address <contract> \
     --owner <public key> --source <identity> --network testnet --dry-run
   ```

3. Read it back:

   ```bash
   stellar registry fetch-hash unverified/potosi-vault --network testnet
   stellar registry fetch-contract-id unverified/potosi-vault --network testnet
   ```

`stellar registry publish --wasm <file>` publishes a file instead of a hash. In the source of 0.3.3 its `--wasm-name` and `--binver` options seem to require another option, although the plugin's own guide uses them alone. `publish-hash` avoids the question.

- **Key:** any funded testnet identity. It pays the fee and becomes the author. Only the author can publish the next version, so it should be a key the project keeps. It needs no power over the contracts.
- **Testnet:** yes.
- **It lasts.** A version cannot be replaced; the next must be higher. Publishing makes the name and the author's address public. A testnet reset removes it.
- **It is not verified source.** The registry's "Verified Build" mark needs a release built by CI, as above, and deployed through the registry. `register-contract` does not give it.

**Not in the deployment of 2026-12-31** ([release.md](release.md#the-second-deployment)). Three things stand in the way, and none is in the contracts: the workflow of step 2 does not exist and can only run once it is on GitHub, the deploy scripts build their own files instead of taking those of a release, and `pnpm wasm:hashes` would have to build with the same `--meta` and on the system that built the vault, which gave another hash on Linux. Until the last one is solved, a deployment from CI could not be reproduced on the computer that checks it.

## What to do first

With the contracts that exist, only the registry is possible, and it adds a name, not a proof. Verified source is worth more, and it needs a new deployment. If one is made for another reason, such as [S-1](security.md#s-1), build it in CI from the start.
