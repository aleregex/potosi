/** What an address of the Stellar network looks like: an account (G) or a contract (C), with its own check digits. */
const SHAPE = /^[GC][A-Z2-7]{55}$/;
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/**
 * Whether a text is an address that can exist. The last two of its 35 bytes are a
 * CRC-16 (XModem) of the others, so a letter typed wrong does not pass. That the
 * account exists, or accepts what is sent, only the network knows.
 */
export function isNetworkAddress(text: string): boolean {
  if (!SHAPE.test(text)) return false;
  const bytes: number[] = [];
  let bits = 0;
  let held = 0;
  for (const letter of text) {
    held = (held << 5) | LETTERS.indexOf(letter);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((held >> bits) & 0xff);
      held &= (1 << bits) - 1;
    }
  }
  let crc = 0;
  for (const byte of bytes.slice(0, 33)) {
    crc ^= byte << 8;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return bytes[33] === (crc & 0xff) && bytes[34] === crc >> 8;
}

/** An address by its two ends. A short name stays whole. */
export const addressEnds = (address: string): string => (address.length > 16 ? `${address.slice(0, 6)}…${address.slice(-6)}` : address);
