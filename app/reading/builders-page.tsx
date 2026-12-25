import Link from "next/link";
import type { Copy } from "@/lib/i18n";
import { TESTNET_DEPLOYMENT, contractUrl } from "@/lib/potosi/soroban/deployment";

const CALLS = ["deposit(user, amount)", "mint(user, amount)", "repay(user, amount)"];

/** The guide for whoever makes a wallet or an app: what to call, and where. */
export function BuildersPage({ t }: { t: Copy["builders"] }) {
  const contracts = [
    { label: t.contract, id: TESTNET_DEPLOYMENT.vault },
    { label: t.token, id: TESTNET_DEPLOYMENT.ptsi },
  ];
  return (
    <article className="flex flex-col gap-4">
      <h1 className="font-serif text-[28px] font-semibold leading-[1.15]">{t.title}</h1>
      <p className="text-[16px] leading-[1.5]">{t.lead}</p>
      <section className="rounded-form border border-ink bg-surface px-4 py-3.5">
        <h2 className="caps">{t.calls}</h2>
        <ol className="mt-2 flex flex-col gap-3 text-[15px] leading-[1.4]">
          {t.steps.map((step, index) => (
            <li key={step}>
              {step}
              <code className="code mt-0.5 block text-muted">{CALLS[index]}</code>
            </li>
          ))}
        </ol>
      </section>
      <dl className="flex flex-col gap-3">
        {contracts.map(({ label, id }) => (
          <div key={id}>
            <dt className="caps">{label}</dt>
            <dd>
              <a href={contractUrl(id)} target="_blank" rel="noreferrer" className="code break-all underline underline-offset-4 hover:text-positive">
                {id}
              </a>
            </dd>
          </div>
        ))}
      </dl>
      <p className="text-[14px] leading-[1.45] text-muted">{t.note}</p>
      <Link href="/evidence" className="w-fit text-[14px] underline underline-offset-4 hover:text-positive">
        {t.evidence}
      </Link>
    </article>
  );
}
