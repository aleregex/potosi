"use client";

import { useState } from "react";
import { Badge, Button, Card, PageHeader, Stat } from "@/app/ui/primitives";
import { ATTACKS, runAttack, type Attack, type AttackId, type AttackOutcome } from "@/lib/potosi";

interface Session {
  tried: number;
  through: number;
  outcomes: Partial<Record<AttackId, AttackOutcome>>;
}

function Result({ outcome }: { outcome: AttackOutcome }) {
  return (
    <div className="mt-4 space-y-2 border-t border-line pt-3 text-sm" role="status">
      <p className="text-xs text-muted">Simulated run, no network</p>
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
        <span className="numeric break-all font-medium">{outcome.control.call}</span>
      </p>
    </div>
  );
}

export function BreakItScreen() {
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
    <div className="space-y-5">
      <PageHeader
        title="Break It"
        lead="Five attacks, one click each. Every run starts from its own fresh simulated world, so you can try them in any order and as often as you like."
      />

      <div className="grid grid-cols-2 gap-3 sm:max-w-md" aria-live="polite">
        <Stat label="Attacks tried" value={String(session.tried)} testId="attacks-tried" />
        <Stat label="Got through" value={String(session.through)} testId="attacks-through" />
      </div>

      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        {ATTACKS.map((attack) => {
          const outcome = session.outcomes[attack.id];
          return (
            <Card key={attack.id} className="min-w-0">
              <h2 className="text-lg font-semibold">{attack.title}</h2>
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
