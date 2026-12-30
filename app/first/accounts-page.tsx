import { fill, type Copy, type Locale } from "@/lib/i18n";
import { formatMoment } from "@/lib/potosi/present";
import { accountUrl, contractUrl } from "@/lib/potosi/soroban/deployment";
import { repository } from "@/package.json";
import type { ShownAccounts } from "./accounts";
import { Caps, Document, Hairline, Screen, Title } from "./parts";

/** Written here: a constant of a client module is not its value on the server. */
const LINK = "underline underline-offset-2 hover:text-positive";

const WHOSE = ["ours", "cannotTell", "notOurs"] as const;
const METRICS = ["setAside", "gotDollars", "gaveBack"] as const;

const file = (name: string) => `${repository}/blob/main/docs/evidence/${name}`;

/** How many accounts used the vault, whose they are as far as anyone can tell, and who agreed to be named. */
export function AccountsPage({ copy, locale, shown }: { copy: Copy; locale: Locale; shown: ShownAccounts }) {
  const t = copy.accounts;
  const { counts, testers, listed, shown: decided, recorded, time, since, gap } = shown;
  const values = { when: formatMoment(time, locale), since: formatMoment(since, locale) };
  return (
    <Screen
      back="/proof"
      intro={
        <>
          <Title>{t.title}</Title>
          <p className="text-[16px] leading-[1.45] lg:text-pretty lg:text-[18px]">{t.lead}</p>
        </>
      }
    >
      <Document testId="accounts-whose">
        <div className="flex justify-between gap-3">
          <Caps as="h2">{t.whose}</Caps>
          {recorded === null ? null : (
            <span className="caps !text-ink" data-testid="accounts-recorded">
              {t.recordedMark}
            </span>
          )}
        </div>
        <p className="text-[13px] leading-[1.4] text-muted" data-testid="accounts-source">
          {fill(recorded === null ? t.live : t.recorded[recorded], values)}
        </p>
        {gap ? (
          <p className="text-[13px] leading-[1.4]" data-testid="accounts-gap">
            {t.gap}
          </p>
        ) : null}
        <p className="flex items-baseline justify-between gap-3 border-t border-line pt-2 text-[15px]">
          <span className="font-medium">{t.total}</span> <span className="numeric font-medium" data-testid="accounts-total">{counts.accounts}</span>
        </p>
        <dl className="flex flex-col">
          {WHOSE.map((kind) => (
            <div key={kind} className="border-t border-line py-2">
              <dt className="flex items-baseline justify-between gap-3 text-[15px]">
                <span>{t[kind]}</span> <span className="numeric text-[24px] font-medium" data-testid={`accounts-${kind}`}>{counts[kind]}</span>
              </dt>
              <dd className="text-[12px] leading-[1.4] text-muted">{t.how[kind]}</dd>
            </div>
          ))}
        </dl>
      </Document>

      <Document testId="accounts-without">
        <Caps as="h2">{t.without}</Caps>
        <p className="text-[13px] leading-[1.4] text-muted">{t.withoutNote}</p>
        <table className="w-full border-collapse text-[14px]">
          <thead>
            <tr className="text-[12px] text-muted">
              <td />
              <th scope="col" className="w-[76px] py-1 text-right font-normal">{t.day}</th>
              <th scope="col" className="w-[64px] py-1 text-right font-normal">{t.all}</th>
            </tr>
          </thead>
          <tbody>
            {METRICS.map((metric) => (
              <tr key={metric} className="border-t border-line">
                <th scope="row" className="py-2 text-left font-normal">{t.metrics[metric]}</th>
                <td className="numeric py-2 text-right font-medium" data-testid={`accounts-${metric}-day`}>{counts[metric].day}</td>
                <td className="numeric py-2 text-right font-medium" data-testid={`accounts-${metric}-total`}>{counts[metric].total}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-[12px] leading-[1.4] text-muted">{t.gaveBackHow}</p>
      </Document>

      <Document testId="accounts-testers">
        <Caps as="h2">{t.testers}</Caps>
        <p className="text-[13px] leading-[1.4] text-muted">{t.testersHow}</p>
        {testers.length === 0 ? (
          <p className="border-t border-line pt-2 text-[15px]" data-testid="accounts-no-tester">
            {t.noTesters}
          </p>
        ) : (
          <ul>
            {testers.map(({ name, said, date, account, agreedIn }) => (
              <li key={account} data-testid="accounts-tester" className="border-t border-line py-2">
                <p className="text-[15px] font-medium">{name}</p>
                {said === undefined ? null : <blockquote className="text-[15px] leading-[1.4]">{said}</blockquote>}
                <p className="text-[12px] text-muted">{date}</p>
                {agreedIn?.startsWith(`${repository}/issues/`) ? (
                  <a href={agreedIn} target="_blank" rel="noreferrer" data-testid="accounts-agreed" className={`block w-fit text-[13px] ${LINK}`}>
                    {t.agreedIn}
                  </a>
                ) : null}
                <a href={(account.startsWith("C") ? contractUrl : accountUrl)(account)} target="_blank" rel="noreferrer" className={`code break-all text-[13px] ${LINK}`}>
                  {account}
                </a>
              </li>
            ))}
          </ul>
        )}
      </Document>

      <Document testId="accounts-limits">
        <Caps as="h2">{t.limits}</Caps>
        {t.limitsText.map((paragraph) => (
          <p key={paragraph} className="text-[14px] leading-[1.45]">
            {paragraph}
          </p>
        ))}
        <p className="text-[14px] leading-[1.45]" data-testid="accounts-decided">
          {fill(t.decided, { count: decided })}
        </p>
        <Hairline />
        <a href={file("our-accounts.json")} target="_blank" rel="noreferrer" data-testid="accounts-list" className={`text-[14px] ${LINK}`}>
          {fill(t.list, { count: listed })}
        </a>
        <a href={file("accounts.json")} target="_blank" rel="noreferrer" data-testid="accounts-record" className={`text-[14px] ${LINK}`}>
          {t.record}
        </a>
      </Document>
    </Screen>
  );
}
