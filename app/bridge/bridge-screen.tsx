"use client";

import Link from "next/link";
import { usePotosi } from "@/app/potosi-provider";
import { EnterDemoButton } from "@/app/ui/account-gate";
import { Figure } from "@/app/ui/figure";
import { Button, Notice, Row, SECTION, SECTION_TITLE, Skeleton, TEXT_LINK } from "@/app/ui/primitives";
import { useFollowing } from "@/app/ui/use-reading";
import { RECORDED_TRANSFER, formatAmount, shortAddress, type BridgeBalances } from "@/lib/potosi";

const DOCS = "https://github.com/aleregex/potosi/blob/main/docs/cctp.md";

const amount = (value: bigint | null) => formatAmount(value ?? 0n);

function Proof({ href, hash, testId }: { href: string; hash: string; testId: string }) {
  return (
    <a className="code break-all font-semibold text-accent underline decoration-muted decoration-2 underline-offset-4" href={href} target="_blank" rel="noreferrer" data-testid={testId}>
      {hash.slice(0, 10)}…
    </a>
  );
}

function Own({ own, simulated }: { own: BridgeBalances; simulated: boolean }) {
  const from = (what: string) => (simulated ? "Simulated: nothing is read from a network" : `Read from ${what} on testnet`);
  return (
    <dl className="mt-1">
      <Figure
        label="Circle's USDC, the one that arrives from Ethereum"
        value={amount(own.circle)}
        source={own.circle === null ? "Your account is not set up to hold it" : from("Circle's token")}
        testId="bridge-circle"
      />
      <Figure label="The swap pool's test USDC" value={amount(own.swapPool)} source={from("Soroswap's test token")} testId="bridge-swap-usdc" />
      <Figure
        label="The lending pool's test USDC"
        value={amount(own.lendingPool)}
        source={own.lendingPool === null ? "Your account is not set up to hold it" : from("Blend's test token")}
        testId="bridge-lending-usdc"
      />
    </dl>
  );
}

export function BridgeScreen() {
  const { account } = usePotosi();
  const { data, failed, refresh } = useFollowing((client, user) => client.bridge(user));

  return (
    <div className="max-w-3xl space-y-6">
      <header>
        <h1 className="display max-w-[30ch] text-pretty text-[26px] lg:text-[34px]" data-testid="bridge-headline">
          {formatAmount(RECORDED_TRANSFER.amount)} USDC came from Ethereum to Stellar testnet in the one transfer we have run.
        </h1>
        <p className="mt-2 max-w-2xl text-body text-muted">
          With Circle&apos;s transfer protocol (CCTP), USDC is destroyed on Ethereum Sepolia and, once Circle signs for it, the same amount
          is issued on Stellar testnet. It is run from the command line with an Ethereum test key: this screen starts no transfer and asks
          for no key.
        </p>
        <a className={TEXT_LINK} href={DOCS} target="_blank" rel="noreferrer">
          How a transfer is run
        </a>
      </header>

      <Notice testId="bridge-different">
        The USDC that arrives this way is not the USDC of Potosí&apos;s swap pool or lending pool. They are three different test tokens, so
        what arrives from Ethereum cannot be used in either pool.
      </Notice>

      {failed ? (
        <Notice tone="warning" title="Could not read the balances" testId="bridge-failed">
          <p>{data === null ? "Nothing to show until the network answers." : "The figures are from the last time it answered."}</p>
          <Button variant="secondary" className="mt-2" onClick={refresh} data-testid="bridge-retry">
            Try again
          </Button>
        </Notice>
      ) : null}

      <section className={SECTION} aria-labelledby="yours-heading">
        <h2 id="yours-heading" className={SECTION_TITLE}>
          Your test account
        </h2>
        {account === null ? (
          <div className="mt-2" data-testid="bridge-gate">
            <p className="mb-3 text-small text-muted">With a test account you see what it holds of each.</p>
            <EnterDemoButton />
          </div>
        ) : data?.own ? (
          <Own own={data.own} simulated={data.simulated} />
        ) : failed ? null : (
          <div data-testid="bridge-loading">
            <p className="my-2 text-small text-muted" role="status">
              Reading your balances…
            </p>
            <Skeleton className="h-40" />
          </div>
        )}
      </section>

      <section className={SECTION} aria-labelledby="transfer-heading" data-testid="bridge-transfer">
        <h2 id="transfer-heading" className={SECTION_TITLE}>
          The recorded transfer
        </h2>
        <p className="mt-0.5 text-small text-muted">A real transfer between the two test networks, on {RECORDED_TRANSFER.date}.</p>
        <dl className="mt-2">
          <Row label="Amount" value={`${formatAmount(RECORDED_TRANSFER.amount)} USDC`} />
          <Row label="Sent from Ethereum Sepolia" value={<Proof href={RECORDED_TRANSFER.burnUrl} hash={RECORDED_TRANSFER.burnTx} testId="bridge-burn" />} />
          <Row label="Arrived on Stellar testnet" value={<Proof href={RECORDED_TRANSFER.mintUrl} hash={RECORDED_TRANSFER.mintTx} testId="bridge-mint" />} />
          <Row
            label="Received by"
            value={
              <span className="code" title={RECORDED_TRANSFER.recipient}>
                {shortAddress(RECORDED_TRANSFER.recipient)}
              </span>
            }
          />
          <Row
            label="That account holds now"
            value={
              <span data-testid="bridge-recipient">
                {data?.recipientNow != null ? `${formatAmount(data.recipientNow)} USDC, read now` : data?.simulated ? "Not read in the simulation" : "Not read yet"}
              </span>
            }
          />
        </dl>
      </section>

      <Link href="/lend" className={TEXT_LINK}>
        Borrow the lending pool&apos;s USDC against PTSI
      </Link>
    </div>
  );
}
