import { repository } from "@/package.json";
import { HomeActions } from "./home-actions";
import { RecentActivity } from "./recent-activity";
import { marketFact } from "./market-fact";
import { SECTION_TITLE } from "@/app/ui/primitives";
import { PtsiNote } from "@/app/ui/ptsi-note";
import { StoryLoop } from "@/app/ui/story-loop";

const MARKET = marketFact();

/** One statement for each zone of the map, in the zone's own color. */
const STEPS = [
  { title: "Lock your bonds", text: "Put your tokenized Treasury bonds in the vault. They stay yours and keep earning.", mark: "bg-silver" },
  { title: "Get dollars", text: "Receive PTSI dollars worth up to 90% of the bonds, without selling them.", mark: "bg-ink" },
  { title: "Spend any day", text: "Pay with those dollars at any hour, weekends included. Give them back to unlock your bonds.", mark: "bg-muted" },
];

export function HowItWorksScreen() {
  return (
    <div className="space-y-10 lg:space-y-12">
      <section className="grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start lg:gap-14">
        <div className="lg:pt-14">
          <h1 className="display-wide text-pretty text-[32px] sm:text-[40px] lg:text-[52px]">
            {MARKET.headline}
          </h1>
          <p className="mt-3 max-w-[60ch] text-small text-muted" data-testid="market-source">
            {MARKET.source}{" "}
            <a className="underline underline-offset-2" href={`${repository}/blob/main/docs/market.md`} target="_blank" rel="noreferrer">
              How it is measured
            </a>
            .
          </p>
          <p className="mt-5 max-w-[52ch] text-[16px] text-muted lg:text-lead">
            Potosí lets you deposit a tokenized Treasury bond (a US government bond held as a digital token), get dollars against it and spend them at any hour, while
            the bond keeps earning.
          </p>
          <div className="mt-6">
            <HomeActions />
          </div>
          <p className="mt-3 text-small text-muted">Nothing to install. A test account is created for you.</p>
        </div>
        <StoryLoop />
      </section>

      <section aria-labelledby="steps-heading">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <h2 id="steps-heading" className={SECTION_TITLE}>
            How it works
          </h2>
          <PtsiNote />
        </div>
        {/* One line in three colors: silver, the vault's green, the dollars' green. */}
        <ol className="mt-4 grid gap-6 sm:grid-cols-3 sm:gap-0">
          {STEPS.map((step) => (
            <li key={step.title} data-testid="home-step">
              <span aria-hidden="true" className={`block h-2 ${step.mark}`} />
              <h3 className="display mt-3 text-lead">{step.title}</h3>
              <p className="mt-1 max-w-[38ch] text-body text-muted sm:pr-6">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <RecentActivity />
    </div>
  );
}
