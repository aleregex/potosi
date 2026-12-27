import Link from "next/link";
import { fill, type Copy, type Locale } from "@/lib/i18n";
import { formatCount, formatMoment, formatMoney } from "@/lib/potosi/present";
import { TESTNET_DEPLOYMENT, accountUrl, contractUrl, transactionUrl } from "@/lib/potosi/soroban/deployment";
import { repository } from "@/package.json";
import { ButtonLink, Caps, Document, Hairline, Screen, Title } from "./parts";
import type { Shown } from "./proof";

/** Written here: a constant of a client module is not its value on the server. */
const LINK = "underline underline-offset-2 hover:text-positive";

const CONTRACTS = ["vault", "ptsi", "price", "bond"] as const;

/** An address or a transaction in full, so that it can be read and copied without the link. */
function Reference({ href, children, testId }: { href: string; children: string; testId?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" data-testid={testId} className={`code break-all text-[13px] ${LINK}`}>
      {children}
    </a>
  );
}

/**
 * One whole loan, one refused attempt and where to check them, as text that is
 * in the page before any script runs.
 */
export function ProofPage({ copy, locale, shown, refused }: { copy: Copy; locale: Locale; shown: Shown; refused: { hash: string; time: number } | null }) {
  const t = copy.proof;
  const { loan, recorded, time } = shown;
  const when = formatMoment(time, locale);
  return (
    <Screen
      back="/"
      intro={
        <>
          <Title>{t.title}</Title>
          <p className="text-[16px] leading-[1.45] lg:text-pretty lg:text-[18px]" data-testid="proof-lead">
            {t.lead}
          </p>
          <p className="text-[14px] leading-[1.45] text-muted lg:text-pretty">{t.network}</p>
          <p className="text-[14px] leading-[1.45]">
            <Link href="/accounts" className={LINK} data-testid="proof-accounts">
              {copy.accounts.link}
            </Link>
          </p>
        </>
      }
      actions={
        <ButtonLink href="/" look="primary" testId="proof-try">
          {t.try}
        </ButtonLink>
      }
    >
      <Document testId="proof-loan">
        <div className="flex justify-between gap-3">
          <Caps as="h2">{t.loan}</Caps>
          {recorded === null ? null : (
            <span className="caps !text-ink" data-testid="proof-recorded">
              {t.recordedMark}
            </span>
          )}
        </div>
        <p className="text-[13px] leading-[1.4] text-muted" data-testid="proof-source">
          {fill(recorded === null ? t.live : t.recorded[recorded], { when })}
        </p>
        <ol className="mt-1 flex flex-col">
          {loan.steps.map(({ kind, amount, time: at, hash }) => (
            <li key={hash} data-testid="proof-step" data-kind={kind} className="border-t border-line py-2">
              <p className="flex items-baseline justify-between gap-3 text-[15px]">
                <span className="font-medium">{t.steps[kind]}</span>{" "}
                <span className="numeric font-medium">
                  {kind === "mint" || kind === "repay" ? formatMoney(amount, locale) : fill(t.bonds, { count: formatCount(amount, locale) })}
                </span>
              </p>
              <p className="text-[12px] text-muted">{formatMoment(at, locale)}</p>
              <Reference href={transactionUrl(hash)}>{hash}</Reference>
            </li>
          ))}
        </ol>
        <Hairline className="mb-1" />
        <p className="text-[12px] text-muted">{t.account}</p>
        <Reference href={(loan.account.startsWith("C") ? contractUrl : accountUrl)(loan.account)} testId="proof-account">
          {loan.account}
        </Reference>
      </Document>

      {refused === null ? null : (
        <Document testId="proof-refused">
          <Caps as="h2">{t.refused}</Caps>
          <p className="text-[15px] leading-[1.4]">{t.refusedText}</p>
          <p className="text-[12px] text-muted">
            {t.refusedLink}. {fill(t.refusedWhen, { when: formatMoment(refused.time, locale) })}
          </p>
          <Reference href={transactionUrl(refused.hash)} testId="proof-refused-link">
            {refused.hash}
          </Reference>
          <Hairline />
          <p className="text-[13px] leading-[1.4] text-muted">{t.refusedLimit}</p>
        </Document>
      )}

      <Document testId="proof-contracts">
        <Caps as="h2">{t.contracts}</Caps>
        <dl className="flex flex-col gap-2">
          {CONTRACTS.map((name) => (
            <div key={name}>
              <dt className="text-[14px]">{t.contract[name]}</dt>
              <dd>
                <Reference href={contractUrl(TESTNET_DEPLOYMENT[name])}>{TESTNET_DEPLOYMENT[name]}</Reference>
              </dd>
            </div>
          ))}
        </dl>
        <Hairline />
        <Caps as="h2">{t.code}</Caps>
        <a href={repository} target="_blank" rel="noreferrer" data-testid="proof-repository" className={`break-all text-[14px] ${LINK}`}>
          {repository}
        </a>
      </Document>
    </Screen>
  );
}
