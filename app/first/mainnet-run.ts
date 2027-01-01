/** The path that one wallet walked on mainnet, from its record, ready for the first screen and for /proof. Nothing here asks the network. */
import record from "@/docs/evidence/mainnet-one-wallet.json";
import { walkedPath, type StepName } from "@/lib/potosi/mainnet-path";
import { formatDate, formatExact, type Locale } from "@/lib/potosi/present";
import { MAINNET_DEPLOYMENT, explorerLinks } from "@/lib/potosi/soroban/deployment";
import { parseAmount } from "@/lib/potosi/units";
import { repository } from "@/package.json";

export const MAINNET_LINKS = explorerLinks(MAINNET_DEPLOYMENT.explorer);
/** The whole run, step by step, with what it does not show. */
export const MAINNET_RUN_DOC = `${repository}/blob/main/docs/mainnet-run.md`;
export const MAINNET_WALLET = record.account;

const { walked, failed } = walkedPath(record.steps);
export const WALKED = walked;
export const FAILED = failed;

/** The steps that the first screen tells. The swap between two of them is told with the dollars it changed. */
export const TOLD = walked.filter(({ name }) => name !== "swap");

const seconds = (at: string) => Date.parse(at) / 1000;
export const walkedAt = (step: { at: string }) => seconds(step.at);
/** The day it began, which is the day of every step: its test checks it. */
export const walkedOn = (locale: Locale) => formatDate(seconds(walked[0].at), locale);

/** An amount of the record, as it is written in a language, with every decimal it has. */
const written = (amount: string, locale: Locale) => formatExact(parseAmount(amount) ?? 0n, locale);

/** What the words of each step need: what was given and what was got. */
export function figuresOf(locale: Locale): Record<StepName, { given: string; got: string }> & { failed: string } {
  const of = ({ amounts: [given, got] }: { amounts: string[] }) => ({ given: written(given, locale), got: got === undefined ? "" : written(got, locale) });
  const steps = Object.fromEntries(walked.map((step) => [step.name, of(step)])) as Record<StepName, { given: string; got: string }>;
  return { ...steps, failed: written(failed.amounts[0], locale) };
}
