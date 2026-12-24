"use client";

import { usePotosi } from "@/app/potosi-provider";
import { Card, Notice, PageHeader, Row } from "@/app/ui/primitives";
import { describeCall, formatClock, operationTitle, type Receipt } from "@/lib/potosi";

const CONTRACTS = ["bond", "price", "vault"] as const;

function OperationRow({ receipt }: { receipt: Receipt }) {
  return (
    <li className="border-b border-line/70 py-3 text-sm last:border-b-0" data-testid="evidence-row">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold">{operationTitle(receipt.operation.kind)}</span>
        <span className="numeric text-muted">{formatClock(receipt.time)}</span>
      </div>
      <p className="numeric mt-1 break-all">{describeCall(receipt.operation)}</p>
      <p className="numeric mt-1 break-all text-muted">
        {receipt.explorerUrl === null ? (
          receipt.hash
        ) : (
          <a className="underline" href={receipt.explorerUrl} target="_blank" rel="noreferrer">
            {receipt.hash}
          </a>
        )}
      </p>
    </li>
  );
}

export function EvidenceScreen() {
  const { mode, snapshot } = usePotosi();
  const history = snapshot === null ? [] : [...snapshot.history].reverse();
  // A simulated receipt is never presented as network data, whatever the mode says.
  const simulated = mode === "mock" || history.some((receipt) => receipt.simulated);

  return (
    <div className="space-y-5">
      <PageHeader title="Evidence" lead="Contract IDs, transaction hashes and explorer links." />

      <Notice tone="warning">
        <p className="text-lg font-semibold" data-testid="evidence-mode">
          {simulated ? "simulated data" : `${mode} data`}
        </p>
        {simulated ? (
          <p className="mt-1">
            Nothing here is on a network. Contract IDs and explorer links appear on this page in testnet mode.
          </p>
        ) : null}
      </Notice>

      <Card>
        <h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-muted">Contracts</h2>
        <dl>
          {CONTRACTS.map((name) => (
            <Row key={name} label={`${name} contract`} value="not deployed in this mode" />
          ))}
        </dl>
      </Card>

      <Card>
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted">Operations in this session</h2>
        {snapshot === null ? (
          <p className="mt-2 text-sm text-muted">Loading…</p>
        ) : history.length === 0 ? (
          <p className="mt-2 text-sm text-muted" data-testid="evidence-empty">
            No operations yet. What you do in this session is listed here, newest first.
          </p>
        ) : (
          <ul>
            {history.map((receipt) => (
              <OperationRow key={receipt.hash} receipt={receipt} />
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
