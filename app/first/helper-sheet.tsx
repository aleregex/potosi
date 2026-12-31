"use client";

import { useId, useRef, useState } from "react";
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
import { Line, Rows, Screen, Title, Waiting } from "./parts";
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

/** What it may and may not do, and when it acts. */
function About() {
  const { copy, locale } = useCopy();
  const t = copy.helper;
  return (
    <>
      <p className="text-small leading-[1.45]" data-testid="helper-powers">
        {t.can} {t.cannot}
      </p>
      <p className="text-small leading-[1.45] text-muted" data-testid="helper-rule">
        {fill(t.rule, { trigger: formatShare(Number(TRIGGER_BPS), locale), target: formatShare(Number(TARGET_BPS), locale) })}
      </p>
    </>
  );
}

function Field({ label, value, onChange, testId }: { label: string; value: string; onChange: (value: string) => void; testId: string }) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3 !py-1.5">
      <label htmlFor={id} className="text-body text-muted">
        {label}
      </label>
      <input id={id} data-testid={testId} inputMode="decimal" autoComplete="off" spellCheck={false} value={value} onChange={(event) => onChange(event.target.value)} className="numeric min-h-10 w-28 border border-edge bg-surface px-3 text-right text-body" />
    </div>
  );
}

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
            <TwoSignatures count={2} />
            <ActionButton testId="helper-on" disabled={fault !== null} doing={{ title: copy.progress.doing.helperOn, steps: ["name", "allow"] }} action={turnOn}>
              {t.submit}
            </ActionButton>
          </>
        )
      }
    >
      <About />
      {kind === undefined ? <p data-testid="helper-none">{t.none}</p> : null}
      {offered.length > 1 ? (
        <fieldset className="divide-y divide-line border border-edge" data-testid="helper-choice">
          <legend className="sr-only">{t.choose}</legend>
          {offered.map((one) => (
            <label key={one} className="flex cursor-pointer items-start gap-3 px-3.5 py-3">
              <input type="radio" name={name} data-testid={`helper-choose-${one}`} checked={one === kind} onChange={() => setPicked(one)} className="mt-1 size-4 accent-current" />
              <span className="text-small leading-[1.4] text-muted">
                <span className="block text-body font-semibold text-ink">{t[one].name}</span>
                {t[one].text}
              </span>
            </label>
          ))}
        </fieldset>
      ) : kind === undefined ? null : (
        <p className="text-small leading-[1.4] text-muted" data-testid={`helper-only-${kind}`}>
          <span className="block text-body font-semibold text-ink">{t[kind].name}</span>
          {t[kind].text}
        </p>
      )}
      {kind === "hosted" ? (
        <p className="text-small leading-[1.4]" data-testid="helper-no-promise">
          {t.noPromise}
        </p>
      ) : null}
      {kind === undefined ? null : (
        <div className="flex flex-col gap-2">
          <Rows>
            <Field label={t.perAction} value={perAction} onChange={setPerAction} testId="helper-per-action" />
            <Field label={t.perDay} value={perDay} onChange={setPerDay} testId="helper-per-day" />
            <Field label={t.days} value={days} onChange={setDays} testId="helper-days" />
          </Rows>
          <p className="text-note leading-[1.4] text-muted">{t.units}</p>
          {fault === null ? null : (
            <p role="alert" className="text-small leading-[1.4] text-danger" data-testid="helper-fault">
              {fault}
            </p>
          )}
        </div>
      )}
    </Screen>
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

  async function actNow() {
    setRan(null);
    const run = await runHelperOnce(client, account.address);
    if (run?.problem) throw run.problem;
    setRan(run);
  }

  const said = (run: HelperRun) => {
    if (run.quiet !== null) return fill(t.quiet[run.quiet], { trigger: formatShare(Number(TRIGGER_BPS), locale) });
    const { kind: what, amount } = run.decision.action!;
    return what === "topup" ? fill(t.done.added, { bonds: bonds(amount) }) : fill(t.done.repaid, { amount: money(amount) });
  };

  return (
    <Screen
      intro={<Title>{t.title}</Title>}
      actions={
        <>
          {!ended && status.allowance === 0n ? (
            <ActionButton testId="helper-allow" look="outlined" doing={{ title: copy.progress.doing.helperAllow, steps: ["allow"] }} action={() => allowHelper(submit, account.address, status.limits, price.now)}>
              {t.allow}
            </ActionButton>
          ) : null}
          {kind === "tab" && !ended ? (
            <ActionButton testId="helper-check" action={actNow}>
              {t.act}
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
    >
      <div data-testid="helper-status" data-kind={kind} className="flex flex-col gap-2">
        <p className="text-small leading-[1.4] text-muted">
          <span className="block text-body font-semibold text-ink">
            {t[kind].name} · {ended ? t.ended : t.on}
          </span>
          {t[kind].text}
        </p>
        <p className="numeric text-note text-muted" data-testid="helper-address" title={status.agent}>
          {addressEnds(status.agent)}
        </p>
        <Rows>
          {record === null ? null : (
            <Line label={t.since} testId="helper-since">
              {record.since === null ? t.sinceOld : when(record.since)}
            </Line>
          )}
          <Line label={t.perAction} testId="helper-limit-action">
            {count(status.limits.maxPerOp)}
          </Line>
          <Line label={t.perDay} testId="helper-limit-day">
            {count(status.limits.maxPerDay)}
          </Line>
          <Line label={t.leftAdd} testId="helper-left-add">
            {bonds(leftToday(status.limits.maxPerDay, status.addedToday))}
          </Line>
          <Line label={t.leftRepay} testId="helper-left-repay">
            {money(leftToday(status.limits.maxPerDay, status.repaidToday))}
          </Line>
          <Line label={ended ? t.ended : t.ends} testId="helper-ends">
            {when(status.limits.expiresAt)}
          </Line>
          {kind === "hosted" && lastCheck !== null ? (
            <Line label={t.lastCheck} testId="helper-last-check">
              {when(lastCheck)}
            </Line>
          ) : null}
        </Rows>
      </div>
      {!ended && status.allowance === 0n ? (
        <p className="text-small leading-[1.4] text-danger" data-testid="helper-no-allowance">
          {t.noAllowance}
        </p>
      ) : null}
      <About />
      {kind === "hosted" ? (
        <p className="text-small leading-[1.4]" data-testid="helper-no-promise">
          {t.noPromise}
        </p>
      ) : null}
      <p role="status" className="text-small font-medium leading-[1.4] empty:hidden" data-testid="helper-result">
        {ran === null ? null : said(ran)}
      </p>
      <section className="flex flex-col gap-2">
        <h3 className="text-small font-semibold text-muted">{t.done.title}</h3>
        {record === null ? (
          <p className="text-small text-muted">{failed ? t.done.unread : copy.common.loading}</p>
        ) : record.done.length === 0 ? (
          <p className="text-small text-muted" data-testid="helper-done-none">
            {t.done.none}
          </p>
        ) : (
          <ul className="divide-y divide-line border border-edge" data-testid="helper-done">
            {record.done.map((item) => (
              <Deed key={item.id} item={item} />
            ))}
          </ul>
        )}
        {feed?.windowStart == null ? null : <p className="text-note leading-[1.4] text-muted">{t.done.window}</p>}
      </section>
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
