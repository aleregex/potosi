"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { usePotosi, type AccountSnapshot, type Snapshot } from "@/app/potosi-provider";
import { AccountGate } from "@/app/ui/account-gate";
import { Badge, Button, FORM_SURFACE, INPUT, Notice, PageHeader, Row, SECTION, SECTION_TITLE, Stat } from "@/app/ui/primitives";
import { PtsiNote } from "@/app/ui/ptsi-note";
import { Loading } from "@/app/ui/read-problem";
import {
  BOND_SYMBOL,
  DAY,
  ERROR_MESSAGES,
  PTSI_SYMBOL,
  TARGET_BPS,
  TRIGGER_BPS,
  allowanceFor,
  decide,
  formatAmount,
  formatBps,
  formatClock,
  isPotosiError,
  keeperInput,
  leftToday,
  parseAmount,
  shortAddress,
  type AgentLimits,
  type AgentStatus,
  type Decision,
  type ErrorName,
  type Receipt,
} from "@/lib/potosi";

const LEAD = "A helper that adds bonds or pays back for you when you get close to the limit.";
const MAX_DAYS = 90;

const CAN = ["Add your own bonds to your locked bonds.", "Pay back what you owe with your own PTSI."];
const CANNOT = [
  "Get dollars.",
  "Take bonds out.",
  "Pay anyone.",
  "Sell or swap anything.",
  "Change its own limits.",
  "Act for anyone else.",
];

/** The shared messages that speak of the contract's own words, said plainly. */
const PLAIN: Partial<Record<ErrorName, string>> = {
  AgentLimitExceeded: "Over the limits you set for the helper.",
  AgentExpired: "The helper's time has ended.",
  InvalidRecipient: "That helper address is not valid.",
};

function problemText(error: unknown): string {
  if (!isPotosiError(error)) return "Something went wrong. Nothing was changed.";
  return PLAIN[error.errorName] ?? error.message;
}

/** A label for a helper that exists only in the simulation: there is no key behind it. */
function mockHelperAddress(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(2));
  return `helper-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase()}`;
}

interface Entry {
  id: number;
  time: number;
  what: string;
  reason: string;
  result: string;
}

function describeAction({ action }: Decision): string {
  if (action === null) return "Nothing to do";
  return action.kind === "topup"
    ? `Add ${formatAmount(action.amount)} ${BOND_SYMBOL}`
    : `Pay back ${formatAmount(action.amount)} ${PTSI_SYMBOL}`;
}

function Field({
  label,
  hint,
  testId,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  testId: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="text-small font-medium">
        {label}
      </label>
      <input
        id={id}
        data-testid={testId}
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`numeric mt-1 ${INPUT}`}
      />
      {hint ? <p className="mt-1 text-note text-muted">{hint}</p> : null}
    </div>
  );
}

function SetUp({
  busy,
  onTurnOn,
  onInvalid,
}: {
  busy: boolean;
  onTurnOn: (helper: string, limits: Omit<AgentLimits, "expiresAt">, days: number) => void;
  onInvalid: (message: string) => void;
}) {
  const { mode, helperKey } = usePotosi();
  const [perAction, setPerAction] = useState("100");
  const [perDay, setPerDay] = useState("300");
  const [days, setDays] = useState("7");
  const [address, setAddress] = useState("");

  function turnOn() {
    const maxPerOp = parseAmount(perAction);
    const maxPerDay = parseAmount(perDay);
    const lasts = Number(days.trim());
    if (maxPerOp === null || maxPerOp === 0n || maxPerDay === null) {
      return onInvalid("Enter each limit as a number above zero, with up to 7 decimals.");
    }
    if (maxPerDay < maxPerOp) return onInvalid("The most per day cannot be less than the most per action.");
    if (!Number.isInteger(lasts) || lasts < 1 || lasts > MAX_DAYS) {
      return onInvalid(`Enter a whole number of days, from 1 to ${MAX_DAYS}.`);
    }
    const helper = mode === "mock" ? mockHelperAddress() : address.trim();
    // Left empty, the tab makes a key of its own, where it can.
    if (helper === "" && helperKey === null) return onInvalid("Enter the helper's address.");
    onTurnOn(helper, { maxPerOp, maxPerDay }, lasts);
  }

  return (
    <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-10">
      <section data-testid="helper-powers" className="lg:order-2">
        <h2 className={SECTION_TITLE}>What it can and cannot do</h2>
        <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1">
          <div>
            <p className="text-small font-semibold text-positive">It can</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-small">
              {CAN.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-small font-semibold text-danger">It cannot</p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-small">
              {CANNOT.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-3 text-small text-muted">
          Its rule is fixed: when what you owe is above {formatBps(Number(TRIGGER_BPS))} of your limit, it brings it back
          to {formatBps(Number(TARGET_BPS))}. It adds bonds first and pays back if it cannot.
        </p>
      </section>

      <div className={`lg:order-1 ${FORM_SURFACE}`}>
        <h2 className={SECTION_TITLE}>Set its limits</h2>
        <form
          className="mt-3 max-w-md space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            turnOn();
          }}
        >
          {mode === "mock" ? null : (
            <Field
              label={helperKey === null ? "Helper's address" : "Helper's address (optional)"}
              hint={
                helperKey === null
                  ? "The Stellar address of the program that holds the helper's key."
                  : "Leave it empty and this tab makes a second throwaway key to be your helper. Or type the address of your own program."
              }
              testId="helper-address-input"
              value={address}
              onChange={setAddress}
            />
          )}
          <Field
            label="Most per action"
            hint={`Bonds when it adds, ${PTSI_SYMBOL} when it pays back.`}
            testId="helper-per-action"
            value={perAction}
            onChange={setPerAction}
          />
          <Field
            label="Most per day"
            hint="Counted separately for adding and for paying back."
            testId="helper-per-day"
            value={perDay}
            onChange={setPerDay}
          />
          <Field label="How many days it lasts" testId="helper-days" value={days} onChange={setDays} />
          <Button type="submit" pending={busy} disabled={busy} data-testid="helper-on">
            {busy ? "Turning it on…" : "Turn the helper on"}
          </Button>
        </form>
      </div>
    </div>
  );
}

/** What the helper has sent from this tab, newest first. It stays after a reload. */
function HelperLog({ receipts }: { receipts: Receipt[] }) {
  const sent = receipts
    .filter(({ operation }) => operation.kind === "agent_topup" || operation.kind === "agent_repay")
    .reverse();
  return (
    <section className={SECTION}>
      <h2 className={SECTION_TITLE}>What the helper sent</h2>
      {sent.length === 0 ? (
        <p className="mt-1 text-small text-muted" data-testid="helper-log-empty">
          Nothing from this tab yet.
        </p>
      ) : (
        <ul className="mt-1" data-testid="helper-log">
          {sent.map(({ operation, hash, time, explorerUrl }) => (
            <li key={hash} className="border-b border-line py-2 text-small last:border-b-0" data-testid="helper-log-row">
              <p className="font-medium">
                {operation.kind === "agent_topup"
                  ? `Added ${formatAmount(operation.amount)} ${BOND_SYMBOL} to the locked bonds`
                  : `Paid back ${formatAmount("amount" in operation ? operation.amount : 0n)} ${PTSI_SYMBOL}`}
              </p>
              <p className="text-note text-muted">{formatClock(time)}</p>
              {explorerUrl === null ? null : (
                <a className="code break-all underline" href={explorerUrl} target="_blank" rel="noreferrer" data-testid="helper-log-link">
                  {hash}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Where the helper stands, in one sentence. */
function sentence(status: AgentStatus | null | undefined, now: number): string {
  if (status === undefined) return "Helper";
  if (status === null) return "Nobody is helping this account yet.";
  if (now > status.limits.expiresAt) return "Your helper's time has ended, so it can do nothing.";
  return `A helper may move up to ${formatAmount(status.limits.maxPerOp)} at a time and ${formatAmount(status.limits.maxPerDay)} a day for you.`;
}

function HelperContent({ account, snapshot }: { account: AccountSnapshot; snapshot: Snapshot }) {
  const { client, mode, submit, helperKey } = usePotosi();
  const { address, position, limit } = account;
  const { price, health } = snapshot;
  // undefined while the first read is in flight.
  const [status, setStatus] = useState<AgentStatus | null | undefined>(undefined);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [latest, setLatest] = useState<Entry | null>(null);
  const [history, setHistory] = useState<Entry[]>([]);
  // State changes on the next render; this stops a second click before it.
  const working = useRef(false);
  const entries = useRef(0);

  const reload = useCallback(async () => {
    if (client !== null) setStatus(await client.agentOf(address));
  }, [client, address]);

  // Every change, here or elsewhere, brings a new snapshot.
  useEffect(() => {
    if (client === null) return;
    let current = true;
    client.agentOf(address).then(
      (next) => {
        if (current) setStatus(next);
      },
      (error: unknown) => {
        if (current) setProblem(problemText(error));
      },
    );
    return () => {
      current = false;
    };
  }, [client, address, snapshot]);

  async function run(task: () => Promise<void>) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await task();
    } catch (error) {
      setProblem(problemText(error));
    }
    // After a failure too: one of two transactions may have gone through.
    await reload().catch(() => {});
    working.current = false;
    setBusy(false);
  }

  const turnOn = (helper: string, amounts: Omit<AgentLimits, "expiresAt">, days: number) =>
    run(async () => {
      const limits = { ...amounts, expiresAt: price.now + days * DAY };
      const agent = helper === "" ? await helperKey!.create() : helper;
      await submit({ kind: "set_agent", user: address, agent, limits });
      await submit({
        kind: "approve_topups",
        user: address,
        amount: allowanceFor(limits, price.now),
        expiresAt: limits.expiresAt,
      });
    });

  const allowAgain = ({ limits }: AgentStatus) =>
    run(async () => {
      await submit({
        kind: "approve_topups",
        user: address,
        amount: allowanceFor(limits, price.now),
        expiresAt: limits.expiresAt,
      });
    });

  const turnOff = () =>
    run(async () => {
      await submit({ kind: "revoke_agent", user: address });
      setLatest(null);
      // Also takes back the allowance, so a helper named later does not find it.
      await submit({ kind: "approve_topups", user: address, amount: 0n, expiresAt: 0 });
    });

  const checkNow = () =>
    run(async () => {
      if (client === null) return;
      const [grant, now, balances, terms, state] = await Promise.all([
        client.agentOf(address),
        client.position(address),
        client.balances(address),
        client.price(),
        client.health(),
      ]);
      if (grant === null) return;
      const decision = decide(keeperInput({ status: grant, position: now, balances, price: terms, health: state }));
      let result = "Nothing sent";
      if (decision.action !== null) {
        const { kind, amount } = decision.action;
        const helper = client.as(grant.agent);
        try {
          const receipt =
            kind === "topup"
              ? await helper.agentTopup(grant.agent, address, amount)
              : await helper.agentRepay(grant.agent, address, amount);
          result = `Done, ${receipt.hash}`;
        } catch (error) {
          result = `Not done. ${problemText(error)}`;
        }
      }
      entries.current += 1;
      const entry = {
        id: entries.current,
        time: terms.now,
        what: describeAction(decision),
        reason: decision.reason,
        result,
      };
      setLatest(entry);
      setHistory((list) => [entry, ...list]);
    });

  const ended = status ? price.now > status.limits.expiresAt : false;
  const live = mode !== "mock";
  // In the simulation the page is the helper. On testnet it has to hold the helper's key.
  const canAct = !live || (status ? helperKey?.current() === status.agent : false);

  return (
    <div className="space-y-4 [overflow-wrap:anywhere]">
      <PageHeader title={live ? sentence(status, price.now) : "Helper"} lead={LEAD} />
      <PtsiNote />

      {position.state === "frozen" ? (
        <Notice tone="danger" title="Your account in the vault is frozen" testId="frozen-notice">
          {ERROR_MESSAGES.PositionFrozen}
        </Notice>
      ) : null}
      {health.frozen ? (
        <Notice tone="danger" title="The vault is frozen" testId="vault-frozen-notice">
          Bonds cannot be locked for now. Paying back still works.
        </Notice>
      ) : null}

      {problem !== null ? (
        <Notice tone="danger" title="That did not work" testId="helper-problem">
          {problem}
        </Notice>
      ) : null}

      {status === undefined ? <Loading>Looking for your helper…</Loading> : null}
      {status === null ? <SetUp busy={busy} onTurnOn={turnOn} onInvalid={setProblem} /> : null}

      {status ? (
        <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-10">
          <div className="flex min-w-0 flex-col gap-4 lg:order-2">
            <section data-testid="helper-status">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className={SECTION_TITLE}>Your helper</h2>
                <Badge tone={ended ? "warning" : "positive"} testId="helper-state">
                  {ended ? "Time ended" : "On"}
                </Badge>
              </div>
              <dl className="mt-2">
                <Row
                  label="Helper's address"
                  value={
                    <span className="code" title={status.agent} data-testid="helper-address">
                      {shortAddress(status.agent)}
                    </span>
                  }
                />
                <Row label="Most per action" value={<span data-testid="helper-limit-action">{formatAmount(status.limits.maxPerOp)}</span>} />
                <Row label="Most per day" value={<span data-testid="helper-limit-day">{formatAmount(status.limits.maxPerDay)}</span>} />
                <Row
                  label="Bonds it can still add today"
                  value={
                    <span data-testid="helper-left-add">
                      {formatAmount(leftToday(status.limits.maxPerDay, status.addedToday))} {BOND_SYMBOL}
                    </span>
                  }
                />
                <Row
                  label={`${PTSI_SYMBOL} it can still pay back today`}
                  value={
                    <span data-testid="helper-left-repay">
                      {formatAmount(leftToday(status.limits.maxPerDay, status.repaidToday))} {PTSI_SYMBOL}
                    </span>
                  }
                />
                <Row label={ended ? "Ended" : "Ends"} value={<span data-testid="helper-ends">{formatClock(status.limits.expiresAt)}</span>} />
              </dl>
              {live ? (
                <p className="mt-2 text-note text-muted" data-testid="helper-source">
                  Read back from the vault; the allowance for adding bonds, from the bond.
                </p>
              ) : null}
              {!ended && status.allowance === 0n ? (
                <div className="mt-3 space-y-2">
                  <Notice tone="warning" testId="helper-no-allowance">
                    The vault is not allowed to take bonds from your wallet, so the helper can only pay back.
                  </Notice>
                  <Button variant="secondary" pending={busy} disabled={busy} onClick={() => void allowAgain(status)} data-testid="helper-allow">
                    Let it add bonds
                  </Button>
                </div>
              ) : null}
            </section>

            <Button variant="secondary" className="self-start" pending={busy} disabled={busy} onClick={() => void turnOff()} data-testid="helper-off">
              {live ? "Remove the helper" : "Turn the helper off"}
            </Button>
          </div>
          <div className="flex min-w-0 flex-col gap-6 lg:order-1">
            <div className="grid grid-cols-2 gap-3 [&>*:last-child]:col-span-2 sm:grid-cols-3 sm:[&>*:last-child]:col-span-1">
              <Stat label="Locked bonds" value={formatAmount(position.collateral)} unit={BOND_SYMBOL} testId="stat-collateral" />
              <Stat label="Dollars you owe" value={formatAmount(position.debt)} unit={PTSI_SYMBOL} testId="stat-debt" />
              <Stat label="Your limit" value={formatAmount(limit.maxDebt)} unit={PTSI_SYMBOL} testId="stat-limit" />
            </div>

            <section className={SECTION}>
              <h2 className={SECTION_TITLE}>{live && canAct ? "Let the helper act" : "Check now"}</h2>
              <p className="mt-0.5 text-small text-muted">
                Reads your numbers, applies the rule and, if something is needed, does it with the helper&apos;s limits.
              </p>
              {live && canAct ? (
                <p className="mt-2 text-small" data-testid="helper-hint">
                  The helper signs with its own key, kept in this tab, and only acts above {formatBps(Number(TRIGGER_BPS))} of your limit.
                  To see it act, get all the dollars you can on the Overview first.
                </p>
              ) : null}
              {canAct ? null : (
                <p className="mt-2 text-small" data-testid="helper-elsewhere">
                  On testnet this page cannot sign as the helper, so it cannot act from here.
                </p>
              )}
              <Button className="mt-3" pending={busy} disabled={busy || !canAct} onClick={() => void checkNow()} data-testid="helper-check">
                {live && canAct ? "Let the helper act now" : "Check now"}
              </Button>
              <div role="status">
                {latest !== null ? (
                  <div className="mt-4 border-l-[5px] border-muted pl-4 text-small" data-testid="helper-decision">
                    <p className="font-semibold" data-testid="helper-what">
                      {latest.what}
                    </p>
                    <p className="mt-0.5" data-testid="helper-reason">
                      {latest.reason}
                    </p>
                    <p className="mt-1 text-note text-muted" data-testid="helper-result">
                      {latest.result}
                    </p>
                  </div>
                ) : null}
              </div>
            </section>

            {live ? <HelperLog receipts={snapshot.history} /> : null}

            <section className={SECTION}>
              <h2 className={SECTION_TITLE}>{live ? "Checks" : "History"}</h2>
              {history.length === 0 ? (
                <p className="mt-1 text-small text-muted">No checks yet since you opened this page.</p>
              ) : (
                <ol className="mt-2" data-testid="helper-history">
                  {history.map((entry) => (
                    <li key={entry.id} className="border-b border-line py-2 text-small last:border-b-0">
                      <p className="numeric text-note text-muted">{formatClock(entry.time)}</p>
                      <p className="font-medium">{entry.what}</p>
                      <p>{entry.reason}</p>
                      <p className="text-note text-muted">{entry.result}</p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function HelperScreen() {
  return (
    <AccountGate
      intro={
        <>
          <PageHeader title="Helper" lead={LEAD} />
          <div className="mb-4">
            <PtsiNote />
          </div>
        </>
      }
    >
      {(account, snapshot) => <HelperContent account={account} snapshot={snapshot} />}
    </AccountGate>
  );
}
