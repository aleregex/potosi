/** The six attacks for real: the visitor's own contracts on testnet, and what each attack did to them. */
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Badge, Button, Notice, SECTION, SECTION_TITLE, Spinner, Stat } from "@/app/ui/primitives";
import { ATTACKS, shortAddress, type Attack } from "@/lib/potosi";
import {
  EMPTY_SCENARIO,
  SETUP_STEPS,
  mainRejection,
  nextStep,
  observed,
  setupSeconds,
  type BreakItScenario,
  type LiveAttack,
  type LiveStep,
  type ScenarioContract,
  type ScenarioState,
  type StepRole,
} from "@/lib/potosi/break-it-live";
import type { LoadedRecord } from "@/lib/potosi/break-it-record";
import { accountUrl, contractUrl } from "@/lib/potosi/soroban/deployment";
import { Oracles, Step, TESTNET_INTENTS, TransactionLink } from "./evidence";
import { FebruaryPanel } from "./february";
import { NoRecord } from "./no-record";
import { RecordedRun } from "./recorded-run";

const CONTRACT_NAMES: ReadonlyArray<[ScenarioContract, string]> = [
  ["vault", "Vault"],
  ["ptsi", "PTSI"],
  ["bond", "Test bond"],
  ["price", "Price"],
  ["reflector", "Price source 1"],
  ["redstone", "Price source 2"],
  ["chainlink", "Price source 3"],
];

/** Seconds since this was first shown. */
function Elapsed() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return <span className="numeric">{seconds} s so far</span>;
}

function Checklist({ state }: { state: ScenarioState }) {
  const current = nextStep(state.done);
  return (
    <ol className="mt-3 text-sm lg:columns-2 lg:gap-10" data-testid="scenario-steps">
      {SETUP_STEPS.map((step) => {
        const record = state.done.find(({ id }) => id === step.id);
        const active = current?.id === step.id && state.phase !== "none";
        const status = record ? "done" : active ? (state.phase === "failed" ? "failed" : "running") : "waiting";
        return (
          <li
            key={step.id}
            className={`flex break-inside-avoid gap-2.5 border-b border-line/70 py-2 ${status === "waiting" ? "text-muted" : ""}`}
            data-testid={`scenario-step-${step.id}`}
            data-status={status}
          >
            <span className="mt-0.5 flex w-4 shrink-0 justify-center" aria-hidden="true">
              {status === "running" ? <Spinner /> : <span className={status === "failed" ? "text-danger" : "text-positive"}>{{ done: "✓", failed: "✕", waiting: "" }[status]}</span>}
            </span>
            <span className="min-w-0">
              <span className="sr-only">{{ done: "Done: ", failed: "Failed: ", running: "Now: ", waiting: "To do: " }[status]}</span>
              {step.label}
              {record ? (
                <span className="flex flex-wrap gap-x-2 text-[13px] text-muted">
                  {record.hash === null ? null : <TransactionLink hash={record.hash} />}
                  <span className="numeric">{record.seconds.toFixed(1)} s</span>
                </span>
              ) : null}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function Addresses({ state }: { state: ScenarioState }) {
  const rows = [
    ["Your account (owner and issuer)", state.owner, accountUrl, "owner"] as const,
    ["Attacker's account", state.attacker, accountUrl, "attacker"] as const,
    ...CONTRACT_NAMES.map(([id, name]) => [name, state.contracts[id] ?? null, contractUrl, id] as const),
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3 lg:grid-cols-5">
      {rows.map(([name, address, url, id]) =>
        address === null ? null : (
          <div key={id} className="min-w-0">
            <dt className="text-[13px] text-muted">{name}</dt>
            <dd>
              <a className="code underline" href={url(address)} title={address} target="_blank" rel="noreferrer" data-testid={`scenario-${id}`}>
                {shortAddress(address)}
              </a>
            </dd>
          </div>
        ),
      )}
    </dl>
  );
}

function Setup({ scenario, state }: { scenario: BreakItScenario | null; state: ScenarioState }) {
  const { phase, done } = state;
  if (phase === "ready") {
    return (
      <section className={SECTION} data-testid="scenario-ready">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <h2 className={SECTION_TITLE}>Your contracts are on testnet</h2>
          <Button variant="ghost" className="-ml-4 sm:ml-0" disabled={state.busy !== null} data-testid="scenario-reset" onClick={() => scenario?.startOver()}>
            Start over with new contracts
          </Button>
        </div>
        <p className="mb-4 mt-1 max-w-prose text-[15px] text-muted">
          Only your account in this tab has any power over them. The vault the rest of the app uses is not touched.
        </p>
        <Addresses state={state} />
        <details className="mt-4 text-sm">
          <summary className="inline-flex min-h-11 items-center font-semibold text-accent" data-testid="scenario-summary">
            How they were made: {done.filter(({ hash }) => hash !== null).length} transactions in {Math.round(setupSeconds(done))} s
          </summary>
          <Checklist state={state} />
        </details>
      </section>
    );
  }
  const working = phase === "setting-up";
  return (
    <section className={SECTION} data-testid="scenario-setup-section">
      <h2 className={SECTION_TITLE}>First, get your own copy of the contracts</h2>
      <p className="mt-1 max-w-prose text-[15px] text-muted">
        Three of the attacks need the powers of the bond issuer and of a price source. So your browser creates its own
        vault, bond, PTSI and price contracts on Stellar testnet, and your test account is their only administrator.
        There is no wallet to connect and no server holding a key. It takes about a minute.
      </p>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button pending={working} disabled={working || scenario === null} data-testid="scenario-setup" onClick={() => void scenario?.setUp()}>
          {working ? "Setting up" : phase === "failed" ? "Continue the setup" : "Set up my contracts"}
        </Button>
        {working ? (
          <p className="text-sm text-muted" data-testid="scenario-progress">
            Step {Math.min(done.length + 1, SETUP_STEPS.length)} of {SETUP_STEPS.length}, <Elapsed />
          </p>
        ) : null}
      </div>
      {phase === "failed" ? (
        <div className="mt-4">
          <Notice tone="warning" title="The setup did not finish" testId="scenario-problem">
            {state.problem} What was already made is kept.
          </Notice>
        </div>
      ) : null}
      {phase === "none" ? null : <Checklist state={state} />}
    </section>
  );
}

const VERDICTS: Record<Exclude<LiveAttack["status"], "running">, { text: string; tone: "positive" | "danger" | "warning" }> = {
  rejected: { text: "Rejected as expected", tone: "positive" },
  failed: { text: "Not as expected", tone: "danger" },
  stopped: { text: "Did not finish", tone: "warning" },
};

const ROLE_TITLES: Record<StepRole, string> = {
  attack: "The attack",
  control: "What is allowed still works",
  setup: "Getting ready and putting things back",
};

function Steps({ id, role, steps }: { id: Attack["id"]; role: StepRole; steps: LiveStep[] }) {
  const shown = steps.filter((step) => step.role === role);
  if (shown.length === 0) return null;
  return (
    <div data-testid={`attack-${id}-${role}`}>
      <h3 className="font-semibold">{ROLE_TITLES[role]}</h3>
      <ol>
        {shown.map((step, index) => (
          <Step key={index} testId={`attack-${id}`} step={step} expected={step.expected} />
        ))}
      </ol>
    </div>
  );
}

function Result({ attack }: { attack: LiveAttack }) {
  const { id, status, steps } = attack;
  const rejection = mainRejection(attack);
  const border = { running: "border-silver", rejected: "border-muted", failed: "border-danger", stopped: "border-ink" }[status];
  return (
    <div className={`mt-4 max-w-3xl space-y-4 border-l-[5px] pl-4 text-sm ${border}`} data-testid={`attack-${id}-result`}>
      <div role="status">
        {status === "running" ? (
          <p className="text-muted">Running on testnet: {steps.length === 0 ? "reading the contracts" : `${steps.length} ${steps.length === 1 ? "step" : "steps"} done`}</p>
        ) : (
          <p className="flex flex-wrap items-center gap-2">
            <Badge tone={VERDICTS[status].tone} testId={`attack-${id}-verdict`}>
              {VERDICTS[status].text}
            </Badge>
            {rejection === null ? null : (
              <span className="font-semibold" data-testid={`attack-${id}-code`}>
                {rejection}
              </span>
            )}
            {status === "rejected" ? null : <span className="break-words">{attack.detail}</span>}
          </p>
        )}
      </div>
      {attack.oracles ? <Oracles oracles={attack.oracles} rowId={`attack-${id}-oracle`} priceId={`attack-${id}-price`} /> : null}
      {id === "february" && status !== "running" ? (
        <FebruaryPanel live refusals={steps.filter((step) => step.role === "attack").map(observed)} />
      ) : null}
      <Steps id={id} role="attack" steps={steps} />
      <Steps id={id} role="control" steps={steps} />
      <Steps id={id} role="setup" steps={steps} />
      {attack.notes.length === 0 ? null : (
        <ul className="list-disc space-y-1 break-words pl-5 text-muted" data-testid={`attack-${id}-notes`}>
          {attack.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const LIVE_INTENTS: typeof TESTNET_INTENTS = {
  ...TESTNET_INTENTS,
  weekend: "Get more dollars than the age of the official price allows. It uses the age that price has now: a live network cannot be moved to Sunday.",
};

const NEVER = () => () => {};

export function LiveRun({ scenario, recorded, fallback }: { scenario: BreakItScenario | null; recorded?: LoadedRecord; fallback: ReactNode }) {
  const state = useSyncExternalStore(scenario?.subscribe ?? NEVER, scenario?.state ?? (() => EMPTY_SCENARIO), () => EMPTY_SCENARIO);
  const ready = state.phase === "ready";
  const stopped = ATTACKS.some(({ id }) => state.attacks[id]?.status === "stopped");

  return (
    <>
      <Setup scenario={scenario} state={state} />
      {state.phase === "failed" ? (
        <div className="space-y-4 pt-4" data-testid="break-it-fallback">
          {fallback}
        </div>
      ) : (
        <>
          <div className={`flex flex-wrap items-end justify-between gap-x-10 gap-y-4 ${SECTION}`}>
            <p className="max-w-[52ch] text-[15px] text-muted" data-testid="break-it-live">
              {ready
                ? "Every attack runs for real on your contracts, and takes from a few seconds to a minute. Run them in any order and as often as you like."
                : "These run for real once your contracts are ready."}{" "}
              A call the contracts refuse is seen in simulation, because the network does not take it. Everything else is a
              transaction you can open.
            </p>
            <div className="grid grid-cols-2 gap-10" aria-live="polite">
              <Stat label="Attacks tried" value={String(state.tried)} testId="attacks-tried" />
              <Stat label="Got through" value={String(state.through)} testId="attacks-through" />
            </div>
          </div>
          <ul>
            {ATTACKS.map(({ id, title }) => {
              const attack = state.attacks[id];
              const running = state.busy === id;
              return (
                <li key={id} className="border-t border-line py-5 last:border-b">
                  <div className="gap-6 sm:flex sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <h2 className={SECTION_TITLE}>{title}</h2>
                      <p className="mt-0.5 max-w-prose text-[15px] text-muted">{LIVE_INTENTS[id]}</p>
                    </div>
                    <Button
                      variant={attack ? "secondary" : "primary"}
                      className="mt-3 shrink-0 sm:mt-0 sm:w-40"
                      pending={running}
                      disabled={!ready || state.busy !== null}
                      data-testid={`attack-${id}`}
                      onClick={() => void scenario?.run(id)}
                    >
                      {running ? "Running" : attack ? "Try again" : "Try this attack"}
                    </Button>
                  </div>
                  {attack ? <Result attack={attack} /> : null}
                </li>
              );
            })}
          </ul>
          {!stopped ? null : recorded?.record ? <RecordedRun record={recorded.record} /> : <NoRecord problem={recorded?.problem ?? "missing"} />}
        </>
      )}
    </>
  );
}
