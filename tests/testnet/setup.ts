/**
 * jsdom brings a Uint8Array of its own, and the Stellar SDK refuses bytes that
 * Node's TextEncoder made as "not a Uint8Array". A browser has only one: so
 * does this, taken from Node's Buffer, which extends it.
 */
globalThis.Uint8Array = Object.getPrototypeOf(Buffer) as Uint8ArrayConstructor;
