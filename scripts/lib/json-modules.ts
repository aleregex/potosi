/**
 * The app imports JSON files without saying so, which its bundler accepts and
 * `node` does not. This loads them as modules, so that a script can run the
 * app's own code.
 */
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

const ROOT = new URL("../../", import.meta.url).href;

registerHooks({
  load(url, context, nextLoad) {
    const ours = url.startsWith(ROOT) && url.endsWith(".json") && !url.includes("/node_modules/");
    if (!ours || context.importAttributes.type === "json") return nextLoad(url, context);
    const source = `export default ${readFileSync(new URL(url), "utf8")};`;
    return { format: "module", source, shortCircuit: true };
  },
});
