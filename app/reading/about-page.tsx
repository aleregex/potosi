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

export function AboutPage({ t }: { t: Copy["about"] }) {
  return (
    <article className="flex flex-col gap-4">
      <h1 className="font-serif text-[28px] font-semibold leading-[1.15]">{t.title}</h1>
      {t.paragraphs.map((paragraph) => (
        <p key={paragraph} className="text-[16px] leading-[1.55]">
          {paragraph}
        </p>
      ))}
      <section className="border-t border-ink pt-3">
        <h2 className="caps">{t.sources}</h2>
        <ul className="mt-1 text-[14px]">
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
