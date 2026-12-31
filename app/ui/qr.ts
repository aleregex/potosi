/**
 * A QR code of a short text, written here from the standard (ISO/IEC 18004).
 * It draws one kind: version 4, 33 modules a side, with error level M, which
 * repairs about 15% of the code. In byte mode that holds 62 characters: an
 * address of Stellar has 56.
 */

const SIZE = 33;
/** The two blocks of 4-M: 32 bytes of data and 18 of correction each. */
const DATA = 64;
const BLOCK = 32;
const CORRECTION = 18;
/** The mode and the length take 12 bits, and the end 4. */
export const QR_MOST = DATA - 2;

/** Rows of modules: true is dark. */
export type QrMatrix = boolean[][];

/** Multiplies in the field of 256 elements that the standard uses, with x^8 + x^4 + x^3 + x^2 + 1. */
function times(a: number, b: number): number {
  let product = 0;
  for (let bit = 7; bit >= 0; bit--) {
    product = (product << 1) ^ ((product >> 7) * 0x11d);
    product ^= ((b >> bit) & 1) * a;
  }
  return product;
}

/** The coefficients of (x - 1)(x - 2)(x - 4)… after the first one, which is always 1. */
function generator(degree: number): number[] {
  const result = [...Array<number>(degree - 1).fill(0), 1];
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) result[j] = times(result[j], root) ^ (result[j + 1] ?? 0);
    root = times(root, 2);
  }
  return result;
}

const GENERATOR = generator(CORRECTION);

/** What is left of dividing the data by the generator. */
function correctionOf(data: readonly number[]): number[] {
  const rest = Array<number>(CORRECTION).fill(0);
  for (const byte of data) {
    const factor = byte ^ (rest.shift() ?? 0);
    rest.push(0);
    GENERATOR.forEach((coefficient, at) => (rest[at] ^= times(coefficient, factor)));
  }
  return rest;
}

/** The bytes of the code in the order they are drawn: the two blocks taken in turns, the data and then the correction. */
function codewords(text: Uint8Array): number[] {
  // Byte mode is 0100, then eight bits of length: every byte after that is split in two halves.
  const halves = [4, text.length >> 4, text.length & 15];
  for (const byte of text) halves.push(byte >> 4, byte & 15);
  halves.push(0);
  const data: number[] = [];
  for (let i = 0; i < halves.length; i += 2) data.push((halves[i] << 4) | halves[i + 1]);
  for (let pad = 0xec; data.length < DATA; pad ^= 0xec ^ 0x11) data.push(pad);
  const blocks = [data.slice(0, BLOCK), data.slice(BLOCK)];
  const inTurns = (parts: number[][]) => parts[0].flatMap((byte, at) => [byte, parts[1][at]]);
  return [...inTurns(blocks), ...inTurns(blocks.map(correctionOf))];
}

const MASKS: ReadonlyArray<(row: number, column: number) => boolean> = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/** The marks that are the same in every code of this size. null: a place for data. */
function frame(): Array<Array<boolean | null>> {
  const grid = Array.from({ length: SIZE }, () => Array<boolean | null>(SIZE).fill(null));
  const square = (row: number, column: number, reach: number, dark: (ring: number) => boolean) => {
    for (let r = -reach; r <= reach; r++) {
      for (let c = -reach; c <= reach; c++) {
        if (row + r in grid && column + c in grid) grid[row + r][column + c] = dark(Math.max(Math.abs(r), Math.abs(c)));
      }
    }
  };
  for (let i = 0; i < SIZE; i++) grid[6][i] = grid[i][6] = i % 2 === 0;
  // Three corners with their light border, and the small square of the fourth.
  for (const [row, column] of [[3, 3], [3, SIZE - 4], [SIZE - 4, 3]]) square(row, column, 4, (ring) => ring !== 2 && ring !== 4);
  square(SIZE - 7, SIZE - 7, 2, (ring) => ring !== 1);
  writeFormat(grid, 0);
  return grid;
}

/** The level and the mask, twice, with their own correction. */
function writeFormat(grid: Array<Array<boolean | null>>, mask: number): void {
  // Level M is 00, so the five bits are the mask alone.
  let rest = mask;
  for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >> 9) * 0x537);
  const bits = ((mask << 10) | rest) ^ 0x5412;
  for (let i = 0; i < 15; i++) {
    const dark = ((bits >> i) & 1) === 1;
    // Down the column beside the first corner and along the row under it, over the dotted lines.
    if (i < 8) grid[i < 6 ? i : i + 1][8] = dark;
    else grid[8][i === 8 ? 7 : 14 - i] = dark;
    // Again, beside the other two corners.
    if (i < 8) grid[8][SIZE - 1 - i] = dark;
    else grid[SIZE - 15 + i][8] = dark;
  }
  grid[SIZE - 8][8] = true;
}

/** Where each bit goes: pairs of columns from the right, up and down in turns, without the dotted column. */
function* path(): Generator<[row: number, column: number]> {
  let up = true;
  for (let right = SIZE - 1; right > 0; right -= 2) {
    if (right === 6) right = 5;
    for (let i = 0; i < SIZE; i++) {
      const row = up ? SIZE - 1 - i : i;
      yield [row, right];
      yield [row, right - 1];
    }
    up = !up;
  }
}

/** How hard a code is to read, by the four rules of the standard: the mask with the least is used. */
function penalty(grid: QrMatrix): number {
  let points = 0;
  const lines = [...grid, ...grid.map((_, column) => grid.map((row) => row[column]))];
  for (const line of lines) {
    // How long each run of one colour is, from a light one: the border around the code is light and never ends.
    const runs = [SIZE];
    line.forEach((dark) => {
      if (dark === (runs.length % 2 === 0)) runs[runs.length - 1]++;
      else runs.push(1);
      // Five or more in a row, without the border.
      const own = runs[runs.length - 1] - (runs.length === 1 ? SIZE : 0);
      if (own === 5) points += 3;
      else if (own > 5) points++;
    });
    if (runs.length % 2 === 1) runs[runs.length - 1] += SIZE;
    else runs.push(SIZE);
    // What looks like a corner, 1:1:3:1:1, with four times as much light at one side.
    for (let i = 1; i + 5 < runs.length; i += 2) {
      const [before, one, two, three, four, five, after] = runs.slice(i - 1, i + 6);
      if (two !== one || three !== 3 * one || four !== one || five !== one) continue;
      if (before >= 4 * one && after >= one) points += 40;
      if (after >= 4 * one && before >= one) points += 40;
    }
  }
  for (let r = 1; r < SIZE; r++) {
    for (let c = 1; c < SIZE; c++) {
      if (grid[r][c] === grid[r - 1][c] && grid[r][c] === grid[r][c - 1] && grid[r][c] === grid[r - 1][c - 1]) points += 3;
    }
  }
  const dark = grid.flat().filter(Boolean).length;
  return points + 10 * Math.floor(Math.abs((dark * 100) / SIZE ** 2 - 50) / 5);
}

/** The code of a text, or null when it does not fit. */
export function qrOf(text: string): QrMatrix | null {
  const bytes = new TextEncoder().encode(text);
  if (bytes.length > QR_MOST) return null;
  const bits = codewords(bytes).flatMap((byte) => [7, 6, 5, 4, 3, 2, 1, 0].map((at) => ((byte >> at) & 1) === 1));
  const empty = frame();
  let best: { grid: QrMatrix; points: number } | null = null;
  for (const [index, mask] of MASKS.entries()) {
    const grid = empty.map((row) => [...row]);
    let next = 0;
    // The few places that are left over at the end are light before the mask.
    for (const [row, column] of path()) if (empty[row][column] === null) grid[row][column] = (bits[next++] ?? false) !== mask(row, column);
    writeFormat(grid, index);
    const drawn = grid as QrMatrix;
    const points = penalty(drawn);
    if (best === null || points < best.points) best = { grid: drawn, points };
  }
  return best?.grid ?? null;
}
