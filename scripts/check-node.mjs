/**
 * Stops `pnpm install` on a Node.js that is too old, and says which to install.
 * It is the `preinstall` script: the first command anyone runs, and one place
 * instead of a check in every script.
 */
import { NODE_REQUIREMENT, nodeIsSupported } from "./lib/node-version.mjs";

if (!nodeIsSupported(process.version)) {
  console.error(`Potosí does not run on Node ${process.version}. Install ${NODE_REQUIREMENT} (.nvmrc has 24).`);
  process.exit(1);
}
