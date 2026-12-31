"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { LanguageList, Leave, ROW, RowEnd } from "@/app/ui/frame";
import { Glyph, GoogleLetter, type IconName } from "@/app/ui/icons";
import { useTheme } from "@/app/ui/theme";
import { LOCALE_NAME } from "@/lib/i18n";
import { Info } from "./info";
import { HowSheet } from "./more-sheet";
import { Block, Page, Screen, Title } from "./parts";
import { Sheet, useSheet } from "./sheet";

const SHEETS = ["/language", "/how", "/check"];
const shows = (path: string) => SHEETS.includes(path);
const LIST = "divide-y divide-line border border-edge bg-surface";

/** One list, like the settings of a phone: who is here, how the app looks, and the way to everything that is not done every day. */
export function ProfileScreen() {
  const { copy, locale } = useCopy();
  const { client, account, ended } = usePotosi();
  const { now, turn } = useTheme();
  const sheet = useSheet(shows, "/profile");
  const t = copy.profile;
  // The profile is an account's: without one the visitor goes back to the first screen, or to where one enters when the session ended by itself.
  const router = useRouter();
  const nobody = client !== null && account === null;
  useEffect(() => {
    if (nobody) router.replace(ended ? "/login" : "/");
  }, [router, nobody, ended]);

  const opens = (path: string) => ({ "aria-haspopup": "dialog" as const, onClick: (event: { currentTarget: HTMLElement }) => sheet.show(path, event.currentTarget) });
  const bodies: Record<string, { name: string; body: ReactNode }> = {
    "/language": { name: t.language, body: <Screen intro={<Title>{t.language}</Title>} actions={<LanguageList onSame={sheet.close} />} /> },
    "/how": { name: copy.meta.how, body: <HowSheet /> },
    "/check": { name: t.check, body: <Screen intro={<Title>{t.check}</Title>} actions={<Checks />} /> },
  };
  const shown = bodies[sheet.view?.path ?? ""];
  return (
    <>
      <Page>
        <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col gap-4 lg:flex-none lg:gap-5 lg:pt-4">
          <Title>{t.title}</Title>
          {account === null ? (
            <div className={`${LIST} flex min-h-[76px] items-center px-4`}>
              <Block className="h-5 w-1/2" />
            </div>
          ) : (
            <Account address={account} />
          )}
          <div className={LIST}>
            <button type="button" data-testid="profile-theme" onClick={turn} className={ROW}>
              <Glyph name={now === "dark" ? "night" : "day"} />
              {t.theme}
              <RowEnd value={now === null ? null : t.themes[now]} />
            </button>
            <button type="button" data-testid="profile-language" {...opens("/language")} className={ROW}>
              <Glyph name="language" />
              {t.language}
              <RowEnd value={LOCALE_NAME[locale]} leads />
            </button>
            <button type="button" data-testid="go-how" {...opens("/how")} className={ROW}>
              <Glyph name="how" />
              {copy.account.strip.title}
              <RowEnd leads />
            </button>
            <Row href="/yield" icon="yield" name={t.earns} testId="profile-yield" />
            <Row href="/about" icon="read" name={copy.meta.about} testId="profile-about" />
            <button type="button" data-testid="profile-check" {...opens("/check")} className={ROW}>
              <Glyph name="proof" />
              {t.check}
              <RowEnd leads />
            </button>
          </div>
          {account === null ? null : (
            <div className={LIST}>
              <Leave row />
            </div>
          )}
        </main>
      </Page>
      <Sheet state={sheet} label={shown?.name ?? t.title}>
        {shown?.body}
      </Sheet>
    </>
  );
}

const Row = ({ href, icon, name, testId }: { href: string; icon: IconName; name: string; testId: string }) => (
  <Link href={href} data-testid={testId} className={ROW}>
    <Glyph name={icon} />
    {name}
    <RowEnd leads />
  </Link>
);

/** Where anybody can see for themselves that what Potosí says is so, and the tools. */
function Checks() {
  const t = useCopy().copy.profile;
  return (
    <div className={LIST}>
      <Row href="/proof" icon="bonds" name={t.proof} testId="profile-proof" />
      <Row href="/accounts" icon="profile" name={t.accounts} testId="profile-accounts" />
      <Row href="/break-it" icon="breakIt" name={t.breakIt} testId="profile-break-it" />
      <Row href="/advanced" icon="tools" name={t.advanced} testId="profile-advanced" />
    </div>
  );
}

/** An address by its two ends. A short name stays whole. */
const ends = (address: string) => (address.length > 16 ? `${address.slice(0, 6)}…${address.slice(-6)}` : address);

/** How one came in, the address, which is copied whole, and on which network. Who holds the key is behind a button. */
function Account({ address }: { address: string }) {
  const { copy } = useCopy();
  const { mode, wallet, passkey, pollar } = usePotosi();
  const t = copy.profile;
  const whole = useRef<HTMLParagraphElement>(null);
  const [state, setState] = useState<"ready" | "copied" | "byHand">("ready");
  const kind = pollar?.active ?? (wallet?.active ? "wallet" : passkey?.active ? "passkey" : "test");

  useEffect(() => {
    if (state === "copied") {
      const timer = setTimeout(() => setState("ready"), 2_000);
      return () => clearTimeout(timer);
    }
    // It could not be copied: the whole of it is there, and already selected.
    if (state === "byHand" && whole.current) window.getSelection()?.selectAllChildren(whole.current);
  }, [state]);

  async function copyIt() {
    try {
      // Missing outside a secure context, and refused by some browsers.
      await navigator.clipboard.writeText(address);
      setState("copied");
    } catch {
      setState("byHand");
    }
  }

  return (
    <section data-testid="profile-account" className="border border-edge bg-surface px-4 py-3">
      <div className="flex items-center gap-3.5">
        <span className="grid size-11 shrink-0 place-items-center border border-line">{kind === "google" ? <GoogleLetter /> : <Glyph name={kind === "passkey" ? "fingerprint" : kind === "wallet" ? "wallet" : "profile"} />}</span>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2.5">
            <span className="text-body font-semibold leading-tight" data-testid="profile-kind">
              {t.kinds[kind]}
            </span>
            <span className="border border-line px-1.5 py-0.5 text-[12px] leading-none text-muted" data-testid="profile-network">
              {copy.header.network[mode]}
            </span>
          </p>
          <p className="-mb-2.5 -mt-1.5 flex items-center text-small text-muted">
            <span role="group" aria-label={address} title={address} className="code" data-testid="profile-address">
              {ends(address)}
            </span>
            <button type="button" data-testid="profile-copy" aria-label={t.copy} title={t.copy} onClick={() => void copyIt()} className="grid size-11 shrink-0 place-items-center text-muted hover:text-ink">
              <Glyph name={state === "copied" ? "check" : "copy"} className={`size-4 ${state === "copied" ? "text-ink" : ""}`} />
            </button>
            <span role="status" data-testid="profile-copied" className="text-note">
              {state === "copied" ? t.copied : null}
            </span>
          </p>
        </div>
        {pollar?.active ? (
          <Info about={t.key} testId="profile-info">
            <p data-testid="profile-custody">
              {t.through} {t.custody[pollar.active]}
            </p>
          </Info>
        ) : null}
      </div>
      {state === "byHand" ? (
        <div className="mt-3 flex flex-col gap-1.5 border-t border-line pt-3 text-note leading-[1.45] text-muted">
          <p role="status">{t.byHand}</p>
          <p ref={whole} className="code select-text break-all text-ink" data-testid="profile-whole">
            {address}
          </p>
        </div>
      ) : null}
    </section>
  );
}
