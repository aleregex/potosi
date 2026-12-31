"use client";

import { useState } from "react";
import { usePotosi } from "@/app/potosi-provider";
import { Badge, Button, Notice, PageHeader, SECTION, SECTION_TITLE, Stat } from "@/app/ui/primitives";
import { ATTACKS, formatAmount, runAttack, type Attack, type AttackId, type AttackOutcome, type OracleEvidence } from "@/lib/potosi";
import type { BreakItRecord, LoadedRecord } from "@/lib/potosi/break-it-record";
import { ClosingCase } from "./closing";
import { FebruaryPanel } from "./february";
import { LiveRun } from "./live-run";
import { NoRecord } from "./no-record";
import { RecordedSummary } from "./recorded-summary";
import { RecordedRun } from "./recorded-run";

interface Session {
  tried: number;
  through: number;
  outcomes: Partial<Record<AttackId, AttackOutcome>>;
}

const price7 = (value: bigint | null) => (value === null ? "unavailable" : `$${formatAmount(value, { minDecimals: 7 })}`);

/** What each price source said, which one was left out, and what that did to the price. */
function OracleTable({ id, evidence }: { id: AttackId; evidence: OracleEvidence }) {
  return (
    <div className="max-w-2xl" data-testid={`attack-${id}-oracles`}>
      <p className="font-semibold" data-testid={`attack-${id}-verdict`}>
        {evidence.unchanged ? "The lying source was dropped. The price did not move." : "The price moved."}
      </p>
      <table className="mt-2 w-full text-left">
        <thead>
          <tr className="text-note text-muted">
            <th className="py-1 font-medium">Price source</th>
            <th className="py-1 text-right font-medium">Reported</th>
            <th className="py-1 pl-3 font-medium">Used?</th>
          </tr>
        </thead>
        <tbody>
          {evidence.readings.map((reading) => (
            <tr key={reading.name} className="border-t border-line" data-testid={`attack-${id}-oracle`}>
              <td className="py-1.5 font-medium">{reading.name}</td>
              <td className={`numeric py-1.5 text-right ${reading.counted ? "" : "text-danger line-through"}`}>
                {price7(reading.price)}
              </td>
              <td className="py-1.5 pl-3">
                <Badge tone={reading.counted ? "positive" : "danger"}>{reading.counted ? "Counted" : "Dropped"}</Badge>
                {reading.reason === null ? null : <span className="ml-2 text-note text-muted">{reading.reason}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2" data-testid={`attack-${id}-price`}>
        Price used for getting dollars: <span className="numeric font-semibold">{price7(evidence.priceBefore)}</span> before,{" "}
        <span className="numeric font-semibold">{price7(evidence.priceAfter)}</span> after
        {evidence.unchanged ? " (unchanged)." : "."}
      </p>
    </div>
  );
}

function Result({ outcome }: { outcome: AttackOutcome }) {
  return (
    <div className="mt-4 space-y-2.5 border-l-[5px] border-muted pl-4 text-small" role="status">
      <p className="text-note text-muted">Simulated run, no network</p>
      {outcome.oracles === null ? null : <OracleTable id={outcome.id} evidence={outcome.oracles} />}
      {outcome.oracles === null ? null : (
        <p className="text-muted">Then the attacker asked for what the doubled price would have allowed:</p>
      )}
      {outcome.id === "february" ? <FebruaryPanel /> : null}
      <p className="code break-all">{outcome.call}</p>
      <p className="flex flex-wrap items-center gap-2">
        <Badge tone={outcome.gotThrough ? "danger" : "positive"}>
          {outcome.gotThrough ? "Got through" : "Rejected"}
        </Badge>
        {outcome.errorName === null ? null : (
          <span className="font-semibold" data-testid={`attack-${outcome.id}-code`}>
            {outcome.errorName} ({outcome.code})
          </span>
        )}
      </p>
      {outcome.message === null ? null : <p>{outcome.message}</p>}
      <ul className="list-disc space-y-1 pl-5 text-muted">
        {outcome.notes.map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
      <p className="break-words">
        {outcome.control.ok ? "The legitimate version works: " : "The legitimate version failed: "}
        <span className="code break-words">{outcome.control.call}</span>
      </p>
    </div>
  );
}

/** The attacks on a copy of the rules in this page, with no network. */
function Simulation() {
  const [session, setSession] = useState<Session>({ tried: 0, through: 0, outcomes: {} });

  function run(attack: Attack) {
    const outcome = runAttack(attack.id);
    setSession((current) => ({
      tried: current.tried + 1,
      through: current.through + (outcome.gotThrough ? 1 : 0),
      outcomes: { ...current.outcomes, [attack.id]: outcome },
    }));
  }

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
        <p className="max-w-[52ch] text-body text-muted">
          One click each. Every run starts from its own fresh simulated world, so you can try them in any order and as
          often as you like.
        </p>
        <div className="grid grid-cols-2 gap-10" aria-live="polite">
          <Stat label="Attacks tried" value={String(session.tried)} testId="attacks-tried" />
          <Stat label="Got through" value={String(session.through)} testId="attacks-through" />
        </div>
      </div>

      <ul>
        {ATTACKS.map((attack) => {
          const outcome = session.outcomes[attack.id];
          return (
            <li key={attack.id} className="border-t border-line py-5 last:border-b">
              <div className="gap-6 sm:flex sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h2 className={SECTION_TITLE}>{attack.title}</h2>
                  <p className="mt-0.5 max-w-prose text-body text-muted">{attack.intent}</p>
                </div>
                <Button variant={outcome ? "secondary" : "primary"} className="mt-3 shrink-0 sm:mt-0 sm:w-40" data-testid={`attack-${attack.id}`} onClick={() => run(attack)}>
                  {outcome ? "Try again" : "Try this attack"}
                </Button>
              </div>
              {outcome ? <Result outcome={outcome} /> : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** What testnet mode shows when the live attacks cannot run: the recorded run, and the simulation under it. */
function Fallback({ recorded }: { recorded?: LoadedRecord }) {
  const record = recorded?.record ?? null;
  return (
    <>
      {record === null ? (
        <NoRecord problem={recorded?.problem ?? "missing"}>What you can run here is a simulation.</NoRecord>
      ) : (
        <>
          <RecordedRun record={record} />
          <h2 className={`${SECTION} ${SECTION_TITLE}`}>Run the simulation</h2>
        </>
      )}
      <Notice tone="warning" title={record === null ? "This page is a simulation" : "This section is a simulation"} testId="break-it-simulated">
        The rest of the app is on Stellar testnet, but these attacks run in your browser against a copy of the rules.
        Nothing on this page is sent to the network.
      </Notice>
      <Simulation />
    </>
  );
}

/** `summary` is the recorded run to show in brief before anything can be run; `recorded` is what testnet mode falls back to. */
export function BreakItScreen({ recorded, summary = null }: { recorded?: LoadedRecord; summary?: BreakItRecord | null }) {
  const { mode, client, breakIt } = usePotosi();
  const fallback = <Fallback recorded={recorded} />;
  // Without a client the mode is still starting: the live screen waits for it.
  const live = mode === "testnet" && (breakIt !== null || client === null);
  return (
    <div className="space-y-4">
      <PageHeader title="Break It" lead="Try six attacks and see Potosí's rules stop each one." />
      {summary === null ? null : <RecordedSummary record={summary} />}
      {live ? <LiveRun scenario={breakIt} recorded={recorded} fallback={fallback} /> : mode === "mock" ? <Simulation /> : fallback}
      <ClosingCase live={mode === "testnet"} />
    </div>
  );
}
