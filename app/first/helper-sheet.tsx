"use client";

import { useId, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { useFollowing } from "@/app/ui/use-reading";
import { fill } from "@/lib/i18n";
import {
  DAY,
  HELPER_MAX_DAYS,
  TARGET_BPS,
  TRIGGER_BPS,
  addressEnds,
  allowHelper,
  formatShare,
  helperRecord,
  leftToday,
  mockHelperAddress,
  planHelper,
  readAmount,
  runHelperOnce,
  turnHelperOff,
  turnHelperOn,
  type Activity,
  type AgentStatus,
  type HelperRun,
} from "@/lib/potosi";
import { ActionButton } from "./action-button";
import { useFigures } from "./figures";
import { Fold, Folds, Line, Rows, Screen, Title, Waiting } from "./parts";
import { TwoSignatures, useCovered } from "./progress";
import { useHelper, useLastHelperCheck } from "./use-helper";
import { useVisit, type Visit } from "./use-statement";

/**
 * The helper of the loan: off, with the way to turn it on, or on, with its
 * limits and what it has done. `lastCheck` is when the hosted one last looked,
 * for whoever can tell; without it nothing is said.
 */
export function HelperSheet({ lastCheck }: { lastCheck?: number | null }) {
  const { copy } = useCopy();
  const visit = useVisit();
  const { status, failed } = useHelper();
  const recorded = useLastHelperCheck();
  const covered = useCovered();
  // While an operation is in front, what is under it stays as it was: its button is what tries again.
  const [shown, setShown] = useState(status);
  if (!covered && shown !== status) setShown(status);
  const [turnedOff, setTurnedOff] = useState(false);

  if (visit === null || shown === undefined) {
    if (failed) return <Screen intro={<Title>{copy.helper.title}</Title>}>{<p role="alert">{copy.common.readFailed}</p>}</Screen>;
    return <Waiting />;
  }
  if (shown === null) return <Off visit={visit} turnedOff={turnedOff} onTurnedOn={() => setTurnedOff(false)} />;
  return <On visit={visit} status={shown} lastCheck={lastCheck === undefined ? recorded : lastCheck} onTurnedOff={() => setTurnedOff(true)} />;
}

/** What it does and what it can never do, in two sentences. A key in the tab acts only when it is told to, and that is said too. */
function About({ kind }: { kind?: Kind | "other" }) {
  const { copy } = useCopy();
  const t = copy.helper;
  return (
    <div className="flex flex-col gap-1.5 text-body leading-[1.45]">
      <p data-testid="helper-powers">{t.can}</p>
      <p data-testid="helper-never" className="text-muted">
        {t.cannot}
      </p>
      {kind === "tab" ? (
        <p data-testid="helper-by-hand" className="text-small text-muted">
          {t.byHand}
        </p>
      ) : null}
    </div>
  );
}

/** What only somebody who wants to set it up reads: who runs it, its limits, and what it did. */
function Advanced({ children }: { children: ReactNode }) {
  const { copy, locale } = useCopy();
  const t = copy.helper;
  return (
    <Folds>
      <Fold title={t.advanced} testId="helper-advanced">
        <p data-testid="helper-rule">{fill(t.rule, { trigger: formatShare(Number(TRIGGER_BPS), locale), target: formatShare(Number(TARGET_BPS), locale) })}</p>
        {children}
      </Fold>
    </Folds>
  );
}

/** One limit: its name, what the number means, and the number. */
function LimitRow({ name, hint, children, htmlFor }: { name: string; hint: string; children: ReactNode; htmlFor?: string }) {
  const words = (
    <>
      <span className="block text-body font-medium text-ink">{name}</span>
      <span className="block text-note leading-[1.35] text-muted">{hint}</span>
    </>
  );
  return (
    <div className="flex items-center justify-between gap-3">
      {htmlFor === undefined ? <div className="min-w-0">{words}</div> : <label htmlFor={htmlFor} className="min-w-0">{words}</label>}
      {children}
    </div>
  );
}

function Field({ name, hint, value, onChange, testId }: { name: string; hint: string; value: string; onChange: (value: string) => void; testId: string }) {
  const id = useId();
  return (
    <LimitRow name={name} hint={hint} htmlFor={id}>
      <input id={id} data-testid={testId} inputMode="decimal" autoComplete="off" spellCheck={false} value={value} onChange={(event) => onChange(event.target.value)} className="numeric min-h-11 w-20 shrink-0 border border-edge bg-field px-2.5 text-right text-body text-ink" />
    </LimitRow>
  );
}

const Known = ({ children, testId }: { children: ReactNode; testId: string }) => (
  <span data-testid={testId} className="numeric shrink-0 text-body font-medium text-ink">
    {children}
  </span>
);

type Kind = "hosted" | "tab";

function Off({ visit: { account, price }, turnedOff, onTurnedOn }: { visit: Visit; turnedOff: boolean; onTurnedOn: () => void }) {
  const { copy, locale } = useCopy();
  const { mode, hostedHelper, helperKey, submit } = usePotosi();
  const t = copy.helper;
  const offered: Kind[] = [...(hostedHelper === null ? [] : (["hosted"] as const)), ...(mode === "mock" || helperKey !== null ? (["tab"] as const) : [])];
  const [picked, setPicked] = useState<Kind | null>(null);
  const kind = picked !== null && offered.includes(picked) ? picked : offered[0];
  const [perAction, setPerAction] = useState("100");
  const [perDay, setPerDay] = useState("300");
  const [days, setDays] = useState("7");
  /** The first of the two signatures, when the second did not go through: it is not asked again for the same. */
  const named = useRef<{ key: string; agent: string; expiresAt: number } | null>(null);
  const name = useId();

  const read = (text: string) => {
    const found = readAmount(text, locale);
    return "amount" in found && found.amount > 0n ? found.amount : null;
  };
  const maxPerOp = read(perAction);
  const maxPerDay = read(perDay);
  const lasts = Number(days.trim());
  // Said under the fields as they are typed: the button cannot send it.
  const fault =
    maxPerOp === null || maxPerDay === null
      ? t.badAmount
      : maxPerDay < maxPerOp
        ? t.dayUnder
        : !Number.isInteger(lasts) || lasts < 1 || lasts > HELPER_MAX_DAYS
          ? fill(t.badDays, { least: 1, most: HELPER_MAX_DAYS })
          : null;

  async function turnOn(step: (at: "name" | "allow") => void) {
    if (fault !== null || maxPerOp === null || maxPerDay === null) return;
    const key = [kind, maxPerOp, maxPerDay, lasts].join(" ");
    const earlier = named.current?.key === key ? named.current : null;
    const agent = earlier?.agent ?? (kind === "hosted" ? hostedHelper! : mode === "mock" ? mockHelperAddress() : await helperKey!.create());
    const expiresAt = earlier?.expiresAt ?? price.now + lasts * DAY;
    await turnHelperOn(
      submit,
      { user: account.address, agent, limits: { maxPerOp, maxPerDay, expiresAt }, now: price.now },
      (at) => {
        if (at === "allow") named.current = { key, agent, expiresAt };
        step(at);
      },
      earlier !== null,
    );
    named.current = null;
    onTurnedOn();
  }

  return (
    <Screen
      intro={
        <>
          <Title>{t.title}</Title>
          {turnedOff ? (
            <p role="status" className="text-body font-medium" data-testid="helper-turned-off">
              {t.turnedOff}
            </p>
          ) : null}
        </>
      }
      actions={
        kind === undefined ? undefined : (
          <>
            {fault === null ? null : (
              <p role="alert" className="text-center text-small leading-[1.4] text-danger" data-testid="helper-fault">
                {fault}
              </p>
            )}
            <TwoSignatures count={2} />
            <ActionButton testId="helper-on" disabled={fault !== null} doing={{ title: copy.progress.doing.helperOn, steps: ["name", "allow"] }} action={turnOn}>
              {t.submit}
            </ActionButton>
          </>
        )
      }
      more={
        kind === undefined ? undefined : (
          <Advanced>
            <Rows>
              <Field name={t.perAction} hint={t.hints.perAction} value={perAction} onChange={setPerAction} testId="helper-per-action" />
              <Field name={t.perDay} hint={t.hints.perDay} value={perDay} onChange={setPerDay} testId="helper-per-day" />
              <Field name={t.days} hint={t.hints.days} value={days} onChange={setDays} testId="helper-days" />
            </Rows>
            {offered.length > 1 ? (
              <fieldset className="divide-y divide-line border border-edge" data-testid="helper-choice">
                <legend className="sr-only">{t.choose}</legend>
                {offered.map((one) => (
                  <label key={one} className="flex cursor-pointer items-start gap-3 px-4 py-2.5">
                    <input type="radio" name={name} data-testid={`helper-choose-${one}`} checked={one === kind} onChange={() => setPicked(one)} className="mt-1 size-4 accent-current" />
                    <Who kind={one} />
                  </label>
                ))}
              </fieldset>
            ) : (
              <div data-testid={`helper-only-${kind}`}>
                <Who kind={kind} />
              </div>
            )}
            {kind === "hosted" ? <p data-testid="helper-no-promise">{t.noPromise}</p> : null}
          </Advanced>
        )
      }
    >
      {kind === undefined ? <p data-testid="helper-none">{t.none}</p> : <About kind={kind} />}
    </Screen>
  );
}

/** Who holds the key, by its name. */
function Who({ kind }: { kind: Kind | "other" }) {
  const t = useCopy().copy.helper[kind];
  return (
    <p className="text-small leading-[1.4] text-muted">
      <span className="block text-body font-medium text-ink">{t.name}</span>
      {t.text}
    </p>
  );
}

function useWhen() {
  const { locale } = useCopy();
  return (time: number) => new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(time * 1000);
}

function On({ visit: { client, account, price }, status, lastCheck, onTurnedOff }: { visit: Visit; status: AgentStatus; lastCheck: number | null; onTurnedOff: () => void }) {
  const { copy, locale } = useCopy();
  const { mode, hostedHelper, helperKey, submit } = usePotosi();
  const { money, bonds, count } = useFigures();
  const when = useWhen();
  const t = copy.helper;
  const { data: feed, failed } = useFollowing((reader, address) => reader.activityOf(address!));
  const [ran, setRan] = useState<HelperRun | null>(null);
  const record = feed === null ? null : helperRecord(feed.items);
  const ended = price.now > status.limits.expiresAt;
  const kind = status.agent === hostedHelper ? "hosted" : mode === "mock" || helperKey?.current() === status.agent ? "tab" : "other";

  /** What the rule would do now. The press reads it all again. */
  const planning = useFollowing((reader, address) => planHelper(reader, address!));
  const quiet = planning.data?.quiet ?? null;
  const reason = (why: NonNullable<HelperRun["quiet"]>) => fill(t.quiet[why], { trigger: formatShare(Number(TRIGGER_BPS), locale) });

  async function actNow() {
    setRan(null);
    const run = await runHelperOnce(client, account.address);
    if (run?.problem) throw run.problem;
    setRan(run);
  }

  const said = (run: HelperRun) => {
    if (run.quiet !== null) return reason(run.quiet);
    const { kind: what, amount } = run.decision.action!;
    return what === "topup" ? fill(t.done.added, { bonds: bonds(amount) }) : fill(t.done.repaid, { amount: money(amount) });
  };

  const lacksPermission = !ended && status.allowance === 0n;
  return (
    <Screen
      intro={<Title>{t.title}</Title>}
      actions={
        <>
          {lacksPermission ? (
            <ActionButton testId="helper-allow" look="outlined" doing={{ title: copy.progress.doing.helperAllow, steps: ["allow"] }} action={() => allowHelper(submit, account.address, status.limits, price.now)}>
              {t.allow}
            </ActionButton>
          ) : null}
          <ActionButton
            testId="helper-off"
            look="outlined"
            doing={{ title: copy.progress.doing.helperOff, steps: ["revoke", "takeBack"] }}
            action={async (step) => {
              await turnHelperOff(submit, account.address, step);
              onTurnedOff();
            }}
          >
            {t.turnOff}
          </ActionButton>
        </>
      }
      more={
        <Advanced>
          <Rows>
            <LimitRow name={t.perAction} hint={t.hints.perAction}>
              <Known testId="helper-limit-action">{count(status.limits.maxPerOp)}</Known>
            </LimitRow>
            <LimitRow name={t.perDay} hint={t.hints.perDay}>
              <Known testId="helper-limit-day">{count(status.limits.maxPerDay)}</Known>
            </LimitRow>
            <Line label={t.leftAdd} testId="helper-left-add">
              {bonds(leftToday(status.limits.maxPerDay, status.addedToday))}
            </Line>
            <Line label={t.leftRepay} testId="helper-left-repay">
              {money(leftToday(status.limits.maxPerDay, status.repaidToday))}
            </Line>
            <LimitRow name={ended ? t.ended : t.ends} hint={t.hints.days}>
              <Known testId="helper-ends">{when(status.limits.expiresAt)}</Known>
            </LimitRow>
            {record === null ? null : (
              <Line label={t.since} testId="helper-since">
                {record.since === null ? t.sinceOld : when(record.since)}
              </Line>
            )}
            {kind === "hosted" && lastCheck !== null ? (
              <Line label={t.lastCheck} testId="helper-last-check">
                {when(lastCheck)}
              </Line>
            ) : null}
          </Rows>
          <Who kind={kind} />
          <p className="numeric text-note" data-testid="helper-address" title={status.agent}>
            {addressEnds(status.agent)}
          </p>
          {kind === "hosted" ? <p data-testid="helper-no-promise">{t.noPromise}</p> : null}
          {kind === "tab" && !ended ? (
            <>
              <ActionButton testId="helper-check" look="outlined" disabled={quiet !== null || (planning.data === null && !planning.failed)} action={actNow}>
                {t.act}
              </ActionButton>
              <p className="text-center text-small leading-[1.4] empty:hidden" data-testid="helper-quiet">
                {quiet === null ? null : reason(quiet)}
              </p>
            </>
          ) : null}
          <p role="status" className="text-small font-medium leading-[1.4] text-ink empty:hidden" data-testid="helper-result">
            {ran === null || (ran.quiet !== null && ran.quiet === quiet) ? null : said(ran)}
          </p>
          <section className="flex flex-col gap-2">
            <h3 className="text-small font-semibold text-ink">{t.done.title}</h3>
            {record === null ? (
              <p>{failed ? t.done.unread : copy.common.loading}</p>
            ) : record.done.length === 0 ? (
              <p data-testid="helper-done-none">{t.done.none}</p>
            ) : (
              <ul className="divide-y divide-line border border-line text-ink" data-testid="helper-done">
                {record.done.map((item) => (
                  <Deed key={item.id} item={item} />
                ))}
              </ul>
            )}
            {feed?.windowStart == null ? null : <p className="text-note leading-[1.4]">{t.done.window}</p>}
          </section>
        </Advanced>
      }
    >
      <About kind={kind} />
      <div className="flex flex-col gap-4">
        <Rows>
          <p data-testid="helper-status" data-kind={kind} className="flex items-baseline justify-between gap-3 text-body">
            <span className="font-semibold">{ended ? t.ended : t.on}</span>
            <span className="text-right text-muted">{ended ? when(status.limits.expiresAt) : fill(t.until, { date: when(status.limits.expiresAt) })}</span>
          </p>
        </Rows>
        {lacksPermission ? (
          <p className="text-small leading-[1.4] text-danger" data-testid="helper-no-allowance">
            {t.noAllowance}
          </p>
        ) : null}
      </div>
    </Screen>
  );
}

/** One thing it did, with its transaction. */
function Deed({ item: { kind, amount, time, hash, explorerUrl } }: { item: Activity }) {
  const { copy } = useCopy();
  const { money, bonds } = useFigures();
  const when = useWhen();
  const t = copy.helper.done;
  return (
    <li className="flex flex-col gap-0.5 px-3.5 py-2 text-small" data-testid="helper-deed">
      <span className="font-medium">{kind === "agent_topup" ? fill(t.added, { bonds: bonds(amount ?? 0n) }) : fill(t.repaid, { amount: money(amount ?? 0n) })}</span>
      <span className="numeric text-note text-muted">{when(time)}</span>
      {explorerUrl === null ? (
        <span className="text-note text-muted" title={hash}>
          {t.simulated}
        </span>
      ) : (
        <a href={explorerUrl} target="_blank" rel="noreferrer" data-testid="helper-deed-link" className="min-h-11 content-center underline underline-offset-2">
          {t.link} <span aria-hidden="true">↗</span>
        </a>
      )}
    </li>
  );
}
