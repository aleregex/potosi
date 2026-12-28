/**
 * Whether a deployment record is of the contracts of docs/release.md. The deploy
 * script of that release writes the mark; the records before it have none.
 * Everything that depends on which contracts are live asks this and nothing else.
 */
export const isNextRelease = (record: object): boolean => (record as { release?: string }).release === "delays-and-bounds";
