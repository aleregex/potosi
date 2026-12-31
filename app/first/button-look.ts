import type { Copy } from "@/lib/i18n";
import { isPotosiError } from "@/lib/potosi";

/** Every action looks like something to press: one in copper per view, the others with a border. All of them are 44px tall, the least that a finger needs. */
export const BUTTON = {
  primary: "min-h-11 bg-primary px-4 text-body font-semibold text-on-primary hover:bg-primary-soft",
  outlined: "min-h-11 border border-edge bg-surface px-3 text-body font-medium text-ink hover:bg-desk",
  quiet: "min-h-11 border border-edge bg-surface px-3 text-small font-medium text-ink hover:bg-desk",
  /** What can be done and nobody has to: words, with nothing around them. */
  plain: "min-h-11 px-3 text-small font-medium text-muted hover:text-ink",
  /** A row of a list of actions: a drawing, the name, and under it what it is for. */
  row: "min-h-[52px] !justify-start bg-surface px-3.5 py-1.5 !text-left text-body font-medium text-ink outline-offset-[-3px] hover:bg-desk",
  /** One line of the settings: ROW of app/ui/frame.tsx. */
  setting: "min-h-12 !justify-start !gap-3.5 bg-surface px-4 !text-left text-body font-medium leading-tight text-ink outline-offset-[-3px] hover:bg-desk disabled:text-muted",
  /** The main one, the size of the outlined ones beside it. */
  solid: "min-h-11 border border-primary bg-primary px-3 text-body font-semibold text-on-primary hover:border-primary-soft hover:bg-primary-soft",
};

/** One line over a screen about something that is happening, and what can be done about it. */
export const BANNER = "flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border border-edge bg-surface px-3.5 py-2 text-small leading-[1.4]";
export const BANNER_BUTTON = "inline-flex min-h-11 items-center border border-edge px-3 text-small font-medium hover:bg-desk";

/** A button that cannot be pressed now, whatever its look: grey, and the same everywhere. */
export const BUTTON_OFF = "!cursor-default !border !border-solid !border-line !bg-desk !text-muted";

export const BUTTON_SHAPE = "flex w-full items-center justify-center gap-2.5 text-center";

/** One sentence for any failure, in the visitor's language. The error itself is never shown. */
export function failureText(error: unknown, errors: Copy["errors"]): string {
  const known: Record<string, string> = errors;
  return (isPotosiError(error) && Object.hasOwn(known, error.errorName) && known[error.errorName]) || errors.unknown;
}
