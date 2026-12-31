import { Coin } from "@/app/first/coin";
import type { Copy } from "@/lib/i18n";

/** Where each statement of the page was read. */
export const SOURCES = [
  { title: "Cerro Rico, Wikipedia", href: "https://en.wikipedia.org/wiki/Cerro_Rico" },
  { title: "Spanish dollar, Wikipedia", href: "https://en.wikipedia.org/wiki/Spanish_dollar" },
  { title: "Valer un Potosí, Wikcionario", href: "https://es.wiktionary.org/wiki/valer_un_Potos%C3%AD" },
  {
    title: "A short story about Potosí, Library of Congress",
    href: "https://blogs.loc.gov/international-collections/2022/08/a-short-story-about-potosi-the-largest-south-american-silver-mine-in-the-librarys-collections-part-2-loclr-blogint/",
  },
];

/** The paragraph with the saying that the seal has on its rim. */
const SAYING = 2;

/** At night the pale rim of the picture goes into the dark of the page. By day it is already its colour. */
const RIM = "dark:[mask-image:linear-gradient(to_right,transparent_1%,#000_13%,#000_88%,transparent_99%),linear-gradient(to_bottom,#000_84%,transparent_98%)] dark:[mask-composite:intersect]";

/** The story of the name. On a phone the picture of the mint is under the title, on a desk beside the text. */
export function AboutPage({ t, seal }: { t: Copy["about"]; seal: string }) {
  return (
    <article className="flex flex-col gap-4 lg:grid lg:max-w-none! lg:grid-cols-[minmax(0,648px)_minmax(0,1fr)] lg:gap-x-[72px]">
      <h1 className="font-serif text-[28px] font-semibold leading-[1.15] lg:col-span-2 lg:text-[34px]">{t.title}</h1>
      {/* eslint-disable-next-line @next/next/no-img-element -- already in its final size and format */}
      <img src="/landing/casa-de-moneda.webp" alt="" width={900} height={675} decoding="async" draggable={false} data-testid="about-picture" className={`mx-auto h-auto w-full max-w-[340px] select-none lg:col-start-2 lg:row-start-2 lg:max-w-[440px] ${RIM}`} />
      <div className="flex flex-col gap-4 lg:col-start-1 lg:row-start-2">
        {t.paragraphs.map((paragraph, index) =>
          index === SAYING ? (
            <div key={paragraph} className="flex items-center gap-5 border-y border-line py-4">
              <Coin legend={seal} className="size-20 shrink-0 lg:size-24" />
              <p className="text-pretty font-serif text-lead leading-[1.45] lg:text-head">{paragraph}</p>
            </div>
          ) : (
            <p key={paragraph} className="text-pretty text-body leading-[1.55]">
              {paragraph}
            </p>
          ),
        )}
      </div>
      <section className="border-t border-ink pt-3 lg:col-start-1">
        <h2 className="caps">{t.sources}</h2>
        <ul className="mt-1 text-small">
          {SOURCES.map(({ title, href }) => (
            <li key={href}>
              <a href={href} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center underline underline-offset-4 hover:text-positive">
                {title}
              </a>
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}
