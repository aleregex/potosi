import Link from "next/link";
import { fill, type Copy, type Locale } from "@/lib/i18n";
import { formatCount, formatMoment, formatMoney } from "@/lib/potosi/present";
import { MAINNET_DEPLOYMENT, MAINNET_URLS, TESTNET_DEPLOYMENT, accountUrl, contractUrl, transactionJsonUrl, transactionUrl } from "@/lib/potosi/soroban/deployment";
import { repository } from "@/package.json";
import { FAILED, MAINNET_LINKS, MAINNET_RUN_DOC, MAINNET_WALLET, WALKED, figuresOf, walkedAt, walkedOn } from "./mainnet-run";
import { ButtonLink, Caps, Document, Hairline, Screen, Title } from "./parts";
import type { Shown } from "./proof";

/** Written here: a constant of a client module is not its value on the server. */
const LINK = "underline underline-offset-2 hover:text-positive";

type Attempt = { hash: string; time: number } | null;

const CONTRACTS = ["vault", "ptsi", "price", "bond"] as const;

/** An address or a transaction in full, so that it can be read and copied without the link. */
function Reference({ href, children, testId }: { href: string; children: string; testId?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" data-testid={testId} className={`code break-all text-note ${LINK}`}>
      {children}
    </a>
  );
}

/** A transaction in full, with its page in the explorer and the same as data. */
function Transaction({ hash, json, testId, mainnet = false }: { hash: string; json: string; testId?: string; mainnet?: boolean }) {
  return (
    <p>
      <Reference href={(mainnet ? MAINNET_LINKS.transaction : transactionUrl)(hash)} testId={testId}>
        {hash}
      </Reference>{" "}
      <a href={mainnet ? `${MAINNET_URLS.horizon}/transactions/${hash}` : transactionJsonUrl(hash)} target="_blank" rel="noreferrer" className={`whitespace-nowrap text-note text-muted ${LINK}`}>
        {json}
      </a>
    </p>
  );
}

/** The path of one wallet with real money, from its record: each step, the transfer that failed, the contracts, and what it does not show. */
function MainnetRun({ copy, locale }: { copy: Copy; locale: Locale }) {
  const t = copy.run;
  const figures = figuresOf(locale);
  const steps = [
    ...WALKED.map(({ name, at, tx }) => ({ id: name as string, at, tx, name: t.steps[name].name, text: fill(t.steps[name].text, { ...figures[name], swapped: figures.swap.got }) })),
    { id: "failed", at: FAILED.at, tx: FAILED.tx, name: t.failedStep, text: fill(t.failedText, { amount: figures.failed }) },
  ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return (
    <>
      <Document testId="proof-mainnet">
        <div className="flex justify-between gap-3">
          <Caps as="h2">{t.title}</Caps>
          <span className="caps whitespace-nowrap !text-danger">{t.mark}</span>
        </div>
        <p className="text-note leading-[1.4] text-muted">{fill(t.when, { day: walkedOn(locale) })}</p>
        <ol className="mt-1 flex flex-col">
          {steps.map(({ id, at, tx, name, text }) => (
            <li key={tx} data-testid="proof-mainnet-step" data-step-name={id} className="border-t border-line py-2">
              <p className={`text-body font-medium ${id === "failed" ? "text-danger" : ""}`}>{name}</p>
              <p className="text-small leading-[1.4]">{text}</p>
              <p className="text-note text-muted">{formatMoment(walkedAt({ at }), locale)}</p>
              <Transaction hash={tx} json={copy.proof.json} mainnet />
            </li>
          ))}
        </ol>
        <Hairline className="mb-1" />
        <p className="text-note text-muted">{t.wallet}</p>
        <Reference href={MAINNET_LINKS.account(MAINNET_WALLET)}>{MAINNET_WALLET}</Reference>
        <Hairline />
        <Caps as="h2">{t.notShown}</Caps>
        <p className="text-small leading-[1.45]" data-testid="proof-mainnet-limits">
          {t.limits} {fill(t.failed, { amount: figures.failed })} {t.open}
        </p>
        <a href={MAINNET_RUN_DOC} target="_blank" rel="noreferrer" data-testid="proof-mainnet-doc" className={`w-fit text-small ${LINK}`}>
          {t.full}
        </a>
      </Document>
      <Document testId="proof-mainnet-contracts">
        <Caps as="h2">{t.contracts}</Caps>
        <dl className="flex flex-col gap-2">
          {CONTRACTS.map((name) => (
            <div key={name}>
              <dt className="text-small">{name === "bond" ? t.bond : copy.proof.contract[name]}</dt>
              <dd>
                <Reference href={MAINNET_LINKS.contract(MAINNET_DEPLOYMENT[name])}>{MAINNET_DEPLOYMENT[name]}</Reference>
              </dd>
            </div>
          ))}
        </dl>
      </Document>
    </>
  );
}

/**
 * The run on mainnet, one whole loan on testnet, one refused attempt and where to check them, as text that is
 * in the page before any script runs.
 */
export function ProofPage({ copy, locale, shown, refused, overLimit }: { copy: Copy; locale: Locale; shown: Shown; refused: Attempt; overLimit: Attempt }) {
  const t = copy.proof;
  const { loan, recorded, time } = shown;
  const when = formatMoment(time, locale);
  return (
    <Screen
      back={{ mine: "/settings", anyone: "/" }}
      intro={
        <>
          <Title>{t.title}</Title>
          <p className="text-body leading-[1.45] lg:text-pretty lg:text-head" data-testid="proof-lead">
            {t.lead}
          </p>
          <p className="text-small leading-[1.45] text-muted lg:text-pretty">{t.network}</p>
          <p className="text-small leading-[1.45]">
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
      <MainnetRun copy={copy} locale={locale} />

      <Document testId="proof-loan">
        <div className="flex justify-between gap-3">
          <Caps as="h2">{t.loan}</Caps>
          {recorded === null ? null : (
            <span className="caps !text-ink" data-testid="proof-recorded">
              {t.recordedMark}
            </span>
          )}
        </div>
        <p className="text-note leading-[1.4] text-muted" data-testid="proof-source">
          {fill(recorded === null ? t.live : t.recorded[recorded], { when })}
        </p>
        <ol className="mt-1 flex flex-col">
          {loan.steps.map(({ kind, amount, time: at, hash }) => (
            <li key={hash} data-testid="proof-step" data-kind={kind} className="border-t border-line py-2">
              <p className="flex items-baseline justify-between gap-3 text-body">
                <span className="font-medium">{t.steps[kind]}</span>{" "}
                <span className="numeric font-medium">
                  {kind === "mint" || kind === "repay" ? formatMoney(amount, locale) : fill(t.bonds, { count: formatCount(amount, locale) })}
                </span>
              </p>
              <p className="text-note text-muted">{formatMoment(at, locale)}</p>
              <Transaction hash={hash} json={t.json} />
            </li>
          ))}
        </ol>
        <Hairline className="mb-1" />
        <p className="text-note text-muted">{t.account}</p>
        <Reference href={(loan.account.startsWith("C") ? contractUrl : accountUrl)(loan.account)} testId="proof-account">
          {loan.account}
        </Reference>
      </Document>

      {refused === null ? null : (
        <Document testId="proof-refused">
          <Caps as="h2">{t.refused}</Caps>
          <p className="text-body leading-[1.4]">{t.refusedText}</p>
          <p className="text-note text-muted">
            {t.refusedLink}. {fill(t.refusedWhen, { when: formatMoment(refused.time, locale) })}
          </p>
          <Transaction hash={refused.hash} json={t.json} testId="proof-refused-link" />
          {overLimit === null ? null : (
            <>
              <Hairline />
              <p className="text-body leading-[1.4]">{t.overLimitText}</p>
              <p className="text-note text-muted">
                {t.refusedLink}. {fill(t.overLimitWhen, { when: formatMoment(overLimit.time, locale) })}
              </p>
              <Transaction hash={overLimit.hash} json={t.json} testId="proof-over-limit-link" />
            </>
          )}
        </Document>
      )}

      <Document testId="proof-contracts">
        <Caps as="h2">{t.contracts}</Caps>
        <dl className="flex flex-col gap-2">
          {CONTRACTS.map((name) => (
            <div key={name}>
              <dt className="text-small">{t.contract[name]}</dt>
              <dd>
                <Reference href={contractUrl(TESTNET_DEPLOYMENT[name])}>{TESTNET_DEPLOYMENT[name]}</Reference>
              </dd>
            </div>
          ))}
        </dl>
        <Hairline />
        <Caps as="h2">{t.code}</Caps>
        <a href={repository} target="_blank" rel="noreferrer" data-testid="proof-repository" className={`break-all text-small ${LINK}`}>
          {repository}
        </a>
      </Document>
    </Screen>
  );
}
