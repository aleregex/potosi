/**
 * The Node.js versions this project runs on. Plain JavaScript, so that the check
 * also runs on a Node too old to load TypeScript. The floor of Node 22 is what
 * the test dependencies ask for (jsdom); `engines` in package.json says the same.
 */
export const NODE_REQUIREMENT = "Node 24, or 22.22.2 or later of Node 22";

/**
 * False only for a Node older than the requirement. Newer majors pass: they are
 * not tested, but nothing is gained by refusing them.
 *
 * @param {string} version as in `process.version`
 */
export function nodeIsSupported(version) {
  const [major, minor, patch] = version.replace(/^v/, "").split(".").map(Number);
  if (major >= 24) return true;
  return major === 22 && (minor > 22 || (minor === 22 && patch >= 2));
}
