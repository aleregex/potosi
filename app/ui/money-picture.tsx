import { PTSI_SYMBOL, formatAmount, type Money, type Move } from "@/lib/potosi";

type Field = keyof Money;

const TEST_IDS: Record<Field, string> = {
  bond: "money-bonds",
  ptsi: "money-dollars",
  collateral: "money-locked",
  debt: "money-owed",
  paidOut: "money-paid",
};

export interface MoneyPictureProps {
  /** null while the numbers have never been read. */
  money: Money | null;
  /** How it was before the last movement. Changed numbers show both. */
  before?: Money | null;
  moves?: readonly Move[];
  /** A visible line under the picture. */
  caption?: string;
  /** A short line under the locked bonds. */
  lockedHint?: string;
  /** Room for two numbers side by side in each box. */
  wide?: boolean;
  /** Boxes one under another at every width, for a narrow column. */
  stacked?: boolean;
  testIds?: Partial<Record<Field, string>>;
}

/** The old value, only when the number on screen actually reads differently. */
function previous(money: Money | null, before: Money | null | undefined, field: Field): string | null {
  if (money === null || !before) return null;
  const old = formatAmount(before[field]);
  return old === formatAmount(money[field]) ? null : old;
}

function Amount({
  label,
  field,
  unit,
  hint,
  money,
  before,
  testIds,
}: {
  label: string;
  field: Field;
  unit?: string;
  hint?: string;
} & Pick<MoneyPictureProps, "money" | "before" | "testIds">) {
  const old = previous(money, before, field);
  return (
    <div className="min-w-0">
      <p className="text-[11px] font-medium uppercase tracking-wide text-muted sm:text-xs">{label}</p>
      <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
        {old !== null ? (
          <del className="numeric text-sm text-muted">
            <span className="sr-only">was </span>
            {old}
          </del>
        ) : null}
        <span className="whitespace-nowrap">
          <span
            // A new key replays the animation each time the number changes.
            key={money === null ? "" : String(money[field])}
            className={`numeric inline-block text-xl font-semibold lg:text-[22px] ${old !== null ? "text-accent motion-safe:animate-settle" : ""}`}
            data-testid={testIds?.[field] ?? TEST_IDS[field]}
            data-changed={old !== null ? "true" : undefined}
          >
            {money === null ? "…" : formatAmount(money[field])}
          </span>
          {unit ? <span className="ml-1 text-xs font-medium text-muted">{unit}</span> : null}
        </span>
      </p>
      {hint ? <p className="mt-1 text-xs text-muted">{hint}</p> : null}
    </div>
  );
}

function Box({ title, wide, stacked, testId, children }: { title: string; wide?: boolean; stacked?: boolean; testId?: string; children: React.ReactNode }) {
  return (
    <div className={`min-w-0 rounded-[10px] border border-line bg-surface p-3 lg:p-4 ${stacked ? "" : "flex-1"}`} data-testid={testId}>
      <p className="text-sm font-semibold">{title}</p>
      <div className={`mt-2 grid grid-cols-2 gap-3 ${wide ? "" : "md:grid-cols-1"}`}>{children}</div>
    </div>
  );
}

/** The space between two boxes, holding an arrow for each thing that just moved across it. */
function Lane({ moves, wide, stacked }: { moves: readonly Move[]; wide?: boolean; stacked?: boolean }) {
  if (stacked) {
    if (moves.length === 0) return <div className="h-2 shrink-0" aria-hidden="true" />;
    return (
      <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 py-2">
        {moves.map((move) => (
          <p
            key={`${move.unit}-${move.forward}-${move.amount}`}
            className="whitespace-nowrap rounded-full border border-accent/40 bg-surface px-2.5 py-1 text-xs font-semibold text-accent motion-safe:animate-settle"
            data-testid="money-move"
          >
            <span aria-hidden="true">{move.forward ? "↓ " : "↑ "}</span>
            <span className="numeric">{formatAmount(move.amount)}</span> {move.unit}
          </p>
        ))}
      </div>
    );
  }
  // In a row the lane keeps its width when empty, so the boxes do not jump when an arrow appears.
  // A wide picture never has arrows and only needs a gap.
  const width = wide ? "md:w-3" : "md:w-24";
  if (moves.length === 0) return <div className={`h-2 shrink-0 md:h-auto ${width}`} aria-hidden="true" />;
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-center gap-x-4 gap-y-1 py-2 md:w-24 md:flex-col md:px-1.5 md:py-0">
      {moves.map((move) => {
        // Boxes are stacked on a phone and in a row on wider screens.
        const arrow = (
          <span aria-hidden="true">
            <span className="md:hidden">{move.forward ? "↓" : "↑"}</span>
            <span className="hidden md:inline">{move.forward ? "→" : "←"}</span>
          </span>
        );
        return (
          <p
            key={`${move.unit}-${move.forward}-${move.amount}`}
            className="whitespace-nowrap rounded-full border border-accent/40 bg-surface px-2.5 py-1 text-xs font-semibold text-accent motion-safe:animate-settle md:whitespace-normal md:rounded-md md:px-2 md:text-center"
            data-testid="money-move"
          >
            {move.forward ? null : <>{arrow} </>}
            <span className="numeric">{formatAmount(move.amount)}</span> {move.unit}
            {move.forward ? <> {arrow}</> : null}
          </p>
        );
      })}
    </div>
  );
}

function describeMove(move: Move): string {
  const [from, to] = move.lane === "payee" ? ["the vault", "the person you paid"] : ["your wallet", "the vault"];
  return `${formatAmount(move.amount)} ${move.unit} from ${move.forward ? from : to} to ${move.forward ? to : from}`;
}

/** The whole picture in words, for people who do not see it. */
function describe(money: Money | null, moves: readonly Move[]): string {
  if (money === null) return "Reading your numbers.";
  const parts = [
    `Your wallet: ${formatAmount(money.bond)} bonds and ${formatAmount(money.ptsi)} dollars.`,
    `The vault: ${formatAmount(money.collateral)} locked bonds, and you owe ${formatAmount(money.debt)} dollars.`,
  ];
  if (money.paidOut > 0n) parts.push(`Paid out: ${formatAmount(money.paidOut)} dollars.`);
  if (moves.length > 0) parts.push(`Just moved: ${moves.map(describeMove).join(", and ")}.`);
  return parts.join(" ");
}

/**
 * Where the bonds and the dollars are. Purely presentational: the numbers were
 * read through PotosiClient and are only formatted here.
 */
export function MoneyPicture({ money, before, moves = [], caption, lockedHint, wide, stacked, testIds }: MoneyPictureProps) {
  const shared = { money, before, testIds };
  const paid = money !== null && money.paidOut > 0n;
  return (
    <figure data-testid="money-picture" aria-busy={money === null}>
      <div className={`flex flex-col ${stacked ? "" : "md:flex-row md:items-stretch"}`}>
        <Box title="Your wallet" wide={wide} stacked={stacked}>
          <Amount label="Your bonds" field="bond" {...shared} />
          <Amount label="Dollars you have" field="ptsi" unit={PTSI_SYMBOL} {...shared} />
        </Box>
        <Lane moves={moves.filter((move) => move.lane === "vault")} wide={wide} stacked={stacked} />
        <Box title="The vault" wide={wide} stacked={stacked}>
          <Amount label="Locked as collateral" field="collateral" hint={lockedHint} {...shared} />
          <Amount label="Dollars you owe" field="debt" unit={PTSI_SYMBOL} {...shared} />
        </Box>
        {paid ? (
          <>
            <Lane moves={moves.filter((move) => move.lane === "payee")} wide={wide} stacked={stacked} />
            <Box title="Paid out" wide={wide} stacked={stacked} testId="money-paid-box">
              <Amount label="To a supplier" field="paidOut" unit={PTSI_SYMBOL} {...shared} />
            </Box>
          </>
        ) : null}
      </div>
      <figcaption>
        <span className="sr-only">{describe(money, moves)}</span>
        {caption ? <span className="mt-3 block text-sm text-muted">{caption}</span> : null}
      </figcaption>
    </figure>
  );
}
