/**
 * The rules of the lying-oracle attack are in lib/potosi/break-it-rules.ts,
 * which the app's Break It screen uses too. Here is the table the script prints.
 */
import { show } from "./break-it.ts";
import { counted, normalize, type PriceParams, type Reading } from "../../lib/potosi/break-it-rules.ts";

export {
  accrualTolerance,
  counted,
  lyingPrice,
  normalize,
  type PriceParams,
  type Reading,
} from "../../lib/potosi/break-it-rules.ts";

export function oracleTable(
  readings: Reading[],
  anchor: bigint,
  now: number,
  params: PriceParams,
  liar?: string,
): string {
  const rows = readings.map((reading) => {
    const verdict = counted(reading, anchor, now, params) ? "counted" : "DROPPED";
    const note = reading.name === liar ? "  <- lying" : "";
    const price = show(normalize(reading.price, reading.decimals));
    return `    ${reading.name.padEnd(10)} ${price.padStart(12)}  ${verdict}${note}`;
  });
  return rows.join("\n");
}
