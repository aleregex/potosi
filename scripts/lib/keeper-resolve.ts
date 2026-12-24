/**
 * The app's modules import each other without a file extension, which its
 * bundler accepts and `node` does not. This adds `.ts` to those imports inside
 * lib/potosi, so that a script runs the app's own code rather than a copy.
 */
import { registerHooks } from "node:module";

const APP_LIBRARY = new URL("../../lib/potosi/", import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const bare = /^\.{1,2}\//.test(specifier) && !/\.[a-z]+$/.test(specifier);
    const inside = context.parentURL?.startsWith(APP_LIBRARY);
    return nextResolve(bare && inside ? `${specifier}.ts` : specifier, context);
  },
});
