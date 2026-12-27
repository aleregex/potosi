"use client";

import Link from "next/link";
import { usePotosi } from "@/app/potosi-provider";
import { Notice, PageHeader, Row, SECTION, SECTION_TITLE, TEXT_LINK } from "@/app/ui/primitives";
import { Loading } from "@/app/ui/read-problem";
import { describeCall, formatClock, operationTitle, type Receipt } from "@/lib/potosi";
import { TESTNET_DEPLOYMENT, contractUrl } from "@/lib/potosi/soroban/deployment";

const CONTRACTS = ["bond", "price", "vault"] as const;
const TESTNET_CONTRACTS = ["bond", "price", "ptsi", "vault"] as const;
const PROGRAM_LABELS = { bond: "Bond program", price: "Price program", ptsi: "PTSI program", vault: "Vault program" };

function OperationRow({ receipt }: { receipt: Receipt }) {
  return (
    <li className="border-b border-line/70 py-3 text-[13px] last:border-b-0" data-testid="evidence-row">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="text-[15px] font-semibold">{operationTitle(receipt.operation.kind)}</span>
        <span className="numeric text-muted">{formatClock(receipt.time)}</span>
      </div>
      <p className="code mt-1 break-all">{describeCall(receipt.operation)}</p>
      <p className="code mt-0.5 break-all text-muted">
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
    <div className="space-y-6">
      <PageHeader title="Evidence" lead="A record of what you did here, so you can check it." />

      <Notice tone={simulated ? "warning" : "positive"}>
        <p className="text-[15px] font-semibold" data-testid="evidence-mode">
          {simulated ? "simulated data" : `${mode} data`}
        </p>
        {simulated ? (
          <p className="mt-1">
            Nothing here is on a network. Program IDs and explorer links appear on this page in testnet mode.
          </p>
        ) : (
          <p className="mt-1">
            What you do here is sent to Stellar {mode}, with test tokens that have no value. Each operation is listed
            below with a link to its transaction in a public explorer.
          </p>
        )}
      </Notice>

      <p className="max-w-2xl text-[15px]" data-testid="evidence-elsewhere">
        The list of operations is only yours: it is empty until you do something. Transactions on testnet that anybody can
        check without doing anything here:{" "}
        <Link className={TEXT_LINK} href="/proof">
          a complete loan and two refused attempts
        </Link>{" "}
        and{" "}
        <Link className={TEXT_LINK} href="/accounts">
          the accounts that used the vault
        </Link>
        .
      </p>

      <section className={SECTION}>
        <h2 className={`mb-2 ${SECTION_TITLE}`}>The programs on Stellar that hold the rules</h2>
        <dl>
          {mode === "testnet"
            ? TESTNET_CONTRACTS.map((name) => (
                <Row
                  key={name}
                  label={PROGRAM_LABELS[name]}
                  value={
                    <a
                      className="code break-all underline"
                      href={contractUrl(TESTNET_DEPLOYMENT[name])}
                      target="_blank"
                      rel="noreferrer"
                      data-testid={`contract-${name}`}
                    >
                      {TESTNET_DEPLOYMENT[name]}
                    </a>
                  }
                />
              ))
            : CONTRACTS.map((name) => <Row key={name} label={PROGRAM_LABELS[name]} value="not deployed in this mode" />)}
        </dl>
      </section>

      <section className={SECTION}>
        <h2 className={SECTION_TITLE}>Operations in this session</h2>
        {snapshot === null ? (
          <div className="mt-2">
            <Loading>Reading what you did in this session…</Loading>
          </div>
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
      </section>
    </div>
  );
}
