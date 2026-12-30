/**
 * Builds the tarball of the client of lib/potosi and publishes nothing.
 *
 * Usage: pnpm client:pack [--out <folder>]   (default: dist-client, which git ignores)
 */
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { pack, PACKAGE_NAME } from "./lib/client-package.ts";

const { values } = parseArgs({ options: { out: { type: "string" } } });
const { tarball, size, unpackedSize, files } = pack(values.out ?? resolve(import.meta.dirname, "../dist-client"));
const kb = (bytes: number) => `${Math.round(bytes / 1024)} kB`;
console.log(tarball);
console.log(`${PACKAGE_NAME}: ${files.length} files, ${kb(size)} packed, ${kb(unpackedSize)} unpacked. Not published.`);
