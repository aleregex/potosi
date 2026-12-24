"use client";

import { useState } from "react";
import { usePotosi } from "@/app/potosi-provider";
import { Badge, Button, Card, Notice, PageHeader, Stat } from "@/app/ui/primitives";
import { ATTACKS, formatAmount, runAttack, type Attack, type AttackId, type AttackOutcome, type OracleEvidence } from "@/lib/potosi";
import type { LoadedRecord } from "@/lib/potosi/break-it-record";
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
    <div className="rounded-md border border-line p-3" data-testid={`attack-${id}-oracles`}>
      <p className="font-semibold" data-testid={`attack-${id}-verdict`}>
        {evidence.unchanged ? "The lying source was dropped. The price did not move." : "The price moved."}
      </p>
      <table className="mt-2 w-full text-left">
        <thead>
          <tr className="text-xs uppercase tracking-wide text-muted">
            <th className="py-1 font-medium">Price source</th>
            <th className="py-1 text-right font-medium">Reported</th>
            <th className="py-1 pl-3 font-medium">Used?</th>
          </tr>
        </thead>
        <tbody>
          {evidence.readings.map((reading) => (
            <tr key={reading.name} className="border-t border-line/70" data-testid={`attack-${id}-oracle`}>
              <td className="py-1.5 font-medium">{reading.name}</td>
              <td className={`numeric py-1.5 text-right ${reading.counted ? "" : "text-danger line-through"}`}>
                {price7(reading.price)}
              </td>
              <td className="py-1.5 pl-3">
                <Badge tone={reading.counted ? "positive" : "danger"}>{reading.counted ? "Counted" : "Dropped"}</Badge>
                {reading.reason === null ? null : <span className="ml-2 text-xs text-muted">{reading.reason}</span>}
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
    <div className="mt-4 space-y-2 border-t border-line pt-3 text-sm" role="status">
      <p className="text-xs text-muted">Simulated run, no network</p>
      {outcome.oracles === null ? null : <OracleTable id={outcome.id} evidence={outcome.oracles} />}
      {outcome.oracles === null ? null : (
        <p className="text-muted">Then the attacker asked for what the doubled price would have allowed:</p>
      )}
      <p className="numeric break-all font-medium">{outcome.call}</p>
      <p className="flex flex-wrap items-center gap-2">
        <Badge tone={outcome.gotThrough ? "danger" : "positive"}>
          {outcome.gotThrough ? "Got through" : "Rejected"}
        </Badge>
        {outcome.errorName === null ? null : (
          <span className="numeric font-semibold" data-testid={`attack-${outcome.id}-code`}>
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
        <span className="numeric break-words font-medium">{outcome.control.call}</span>
      </p>
    </div>
  );
}

const NO_RECORD: Record<NonNullable<LoadedRecord["problem"]>, string> = {
  missing: "No run has been recorded.",
  malformed: "The recorded run cannot be read.",
  "other-vault": "The recorded run was made against a different vault from the one this app uses.",
};

export function BreakItScreen({ recorded }: { recorded?: LoadedRecord }) {
  const { mode } = usePotosi();
  const [session, setSession] = useState<Session>({ tried: 0, through: 0, outcomes: {} });

  function run(attack: Attack) {
    const outcome = runAttack(attack.id);
    setSession((current) => ({
      tried: current.tried + 1,
      through: current.through + (outcome.gotThrough ? 1 : 0),
      outcomes: { ...current.outcomes, [attack.id]: outcome },
    }));
  }

  // The record is of testnet, so it is shown in that mode alone.
  const record = mode === "testnet" ? (recorded?.record ?? null) : null;

  return (
    <div className="space-y-4">
      <PageHeader title="Break It" lead="Try five attacks and see Potosí's rules stop each one." />

      {mode === "testnet" && record === null ? (
        <Notice title="No recorded testnet run to show" testId="break-it-no-record">
          {NO_RECORD[recorded?.problem ?? "missing"]} What you can run here is a simulation.
        </Notice>
      ) : null}

      {record === null ? null : (
        <>
          <RecordedRun record={record} />
          <h2 className="border-t border-line pt-4 text-base font-semibold">Run the simulation</h2>
        </>
      )}

      <p className="text-sm text-muted">
        One click each. Every run starts from its own fresh simulated world, so you can try them in any order and as
        often as you like.
      </p>

      {mode === "mock" ? null : (
        <Notice tone="warning" title={record === null ? "This page is a simulation" : "This section is a simulation"} testId="break-it-simulated">
          The rest of the app is on Stellar {mode}, but these attacks run in your browser against a copy of the rules.
          Nothing on this page is sent to the network.
        </Notice>
      )}

      <div className="grid grid-cols-2 gap-3 sm:max-w-sm" aria-live="polite">
        <Stat label="Attacks tried" value={String(session.tried)} testId="attacks-tried" />
        <Stat label="Got through" value={String(session.through)} testId="attacks-through" />
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {ATTACKS.map((attack) => {
          const outcome = session.outcomes[attack.id];
          return (
            <Card key={attack.id} className="min-w-0">
              <h2 className="text-[15px] font-semibold">{attack.title}</h2>
              <p className="mt-1 text-sm text-muted">{attack.intent}</p>
              <Button className="mt-3" data-testid={`attack-${attack.id}`} onClick={() => run(attack)}>
                {outcome ? "Try again" : "Try this attack"}
              </Button>
              {outcome ? <Result outcome={outcome} /> : null}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
