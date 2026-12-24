import { STORY_BONDS, STORY_MINT } from "@/lib/potosi";
import { HomeActions } from "./home-actions";
import { MoneyPicture } from "./ui/money-picture";
import { PtsiNote } from "./ui/ptsi-note";

/** The guided story right after its second step. An example, not anybody's account. */
const EXAMPLE = { bond: 0n, ptsi: STORY_MINT, collateral: STORY_BONDS, debt: STORY_MINT, paidOut: 0n };

const STEPS = [
  { title: "Lock your bonds", text: "Put your tokenized Treasury bonds in the vault. They stay yours and keep earning." },
  { title: "Get dollars", text: "Receive PTSI dollars worth up to 90% of the bonds, without selling them." },
  { title: "Spend any day", text: "Pay with those dollars at any hour, weekends included. Give them back to unlock your bonds." },
];

export default function Home() {
  return (
    <div className="space-y-8">
      <section className="max-w-3xl">
        <p className="text-xs font-semibold uppercase tracking-widest text-accent">A dollar backed by Treasury bonds</p>
        {/* Figures from DefiLlama, to be re-checked on submission day (see docs/claims.json). */}
        <h1 className="mt-2 text-[28px] font-semibold leading-tight tracking-tight lg:text-4xl">
          $11 million of tokenized Treasuries sit on Stellar. $0 of it is at work in DeFi.
        </h1>
        <p className="mt-3 max-w-xl text-[15px] text-muted">
          Potosí lets you deposit a tokenized Treasury bond (a US government bond held as a digital token), get dollars against it and spend them at any hour, while
          the bond keeps earning.
        </p>
        <div className="mt-5">
          <HomeActions />
        </div>
        <p className="mt-3 text-sm text-muted">Nothing to install. A test account is created for you.</p>
      </section>

      <section aria-labelledby="steps-heading">
        <h2 id="steps-heading" className="text-base font-semibold">
          How it works
        </h2>
        <div className="mt-1">
          <PtsiNote />
        </div>
        <ol className="mt-4 grid gap-3 sm:grid-cols-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="rounded-[10px] border border-line bg-surface p-4" data-testid="home-step">
              <p className="numeric text-sm font-semibold text-accent">{index + 1}</p>
              <h3 className="mt-1 text-[15px] font-semibold">{step.title}</h3>
              <p className="mt-1 text-sm text-muted">{step.text}</p>
            </li>
          ))}
        </ol>
        <div className="mt-4">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Example</p>
          <MoneyPicture money={EXAMPLE} caption="Your bonds stay locked. You hold dollars you can spend today." wide />
        </div>
      </section>
    </div>
  );
}
