import Link from "next/link";
import { HomeActions } from "./home-actions";

// Figures from DefiLlama, to be re-checked on submission day (see docs/claims.json).
const BONDS_ON_STELLAR = "$11M";
const BONDS_IN_DEFI = "$0";

const RULES = [
  { title: "Deposit and mint", text: "Deposit a tokenized Treasury bond and mint PTSI for almost its value." },
  { title: "Three exits", text: "Borrow against the bond, sell it to the vault, or pay someone in one step." },
  { title: "Accrual pricing", text: "The price is computed between official updates and checked against several oracles. No price-drop liquidations." },
  { title: "A limit that falls with the hours", text: "The older the official price, the less can be minted. Repaying is never switched off." },
  { title: "1 to 1 redemption", text: "Anyone can swap 1 PTSI for 1 dollar of bond. That holds the price." },
  { title: "Freeze handling", text: "If the issuer freezes a position's collateral, that position is halted and the others carry on." },
];

export default function Home() {
  return (
    <div className="space-y-10">
      <section className="grid gap-8 lg:grid-cols-[1.2fr_1fr] lg:items-center">
        <div>
          <p className="text-sm font-semibold uppercase tracking-widest text-accent">A dollar minted from Treasury bonds</p>
          <h1 className="mt-2 text-4xl font-semibold tracking-tight sm:text-5xl">
            $11 million of tokenized Treasuries sit on Stellar. $0 of it is at work in DeFi.
          </h1>
          <p className="mt-4 max-w-xl text-lg text-muted">
            Potosí lets you deposit a tokenized Treasury bond, mint PTSI dollars against it and spend them at any hour,
            while the bond keeps earning.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <HomeActions />
            <Link href="/price" className="text-sm font-semibold underline underline-offset-4">
              See how the price works
            </Link>
          </div>
          <p className="mt-2 text-xs text-muted">Nothing to install. A test account is created for you.</p>
        </div>

        <dl className="grid grid-cols-2 gap-3">
          <div className="rounded-lg border border-line bg-surface p-5">
            <dt className="text-xs font-medium uppercase tracking-wide text-muted">Tokenized US Treasury bonds on Stellar (USTRY)</dt>
            <dd className="numeric mt-2 text-4xl font-semibold" data-testid="figure-on-stellar">
              {BONDS_ON_STELLAR}
            </dd>
          </div>
          <div className="rounded-lg border border-accent/40 bg-surface p-5">
            <dt className="text-xs font-medium uppercase tracking-wide text-muted">Of them, used in DeFi</dt>
            <dd className="numeric mt-2 text-4xl font-semibold text-accent" data-testid="figure-in-defi">
              {BONDS_IN_DEFI}
            </dd>
          </div>
          <p className="col-span-2 text-xs text-muted">Approximate figures from DefiLlama.</p>
        </dl>
      </section>

      <section aria-labelledby="rules-heading">
        <h2 id="rules-heading" className="text-xl font-semibold">
          How it works
        </h2>
        <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {RULES.map((rule, index) => (
            <li key={rule.title} className="rounded-lg border border-line bg-surface p-4">
              <p className="numeric text-xs font-semibold text-accent">{String(index + 1).padStart(2, "0")}</p>
              <h3 className="mt-1 font-semibold">{rule.title}</h3>
              <p className="mt-1 text-sm text-muted">{rule.text}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
