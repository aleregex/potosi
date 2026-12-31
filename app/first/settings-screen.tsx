"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { LanguageList, Leave, ROW, RowEnd } from "@/app/ui/frame";
import { Glyph, type IconName } from "@/app/ui/icons";
import { SETTINGS, useRoom } from "@/app/ui/places";
import { useTheme } from "@/app/ui/theme";
import { LOCALE_NAME } from "@/lib/i18n";
import { bondsFromFaucet, statementOf } from "@/lib/potosi";
import { useFigures } from "./figures";
import { HowSheet } from "./how-sheet";
import { Page, Screen, Title } from "./parts";
import { ProfileSheet } from "./profile-sheet";
import { Sheet, useSheet } from "./sheet";
import { TestBondsButton } from "./test-bonds";

const SHEETS = ["/account-profile", "/language", "/how"];
const shows = (path: string) => SHEETS.includes(path);
const LIST = "divide-y divide-line border border-edge bg-surface";

/** Behind the person at the top: only a list, like the settings of a phone. The account itself, how the app looks and speaks, what to read and check, and the way out. */
export function SettingsScreen() {
  useRoom(SETTINGS);
  const { copy, locale } = useCopy();
  const { client, account, ended } = usePotosi();
  const { now, turn } = useTheme();
  const sheet = useSheet(shows, SETTINGS);
  const t = copy.settings;
  // They are an account's: without one the visitor goes back to the first screen, or to where one enters when the session ended by itself.
  const router = useRouter();
  const nobody = client !== null && account === null;
  useEffect(() => {
    if (nobody) router.replace(ended ? "/login" : "/");
  }, [router, nobody, ended]);

  const opens = (path: string) => ({ "aria-haspopup": "dialog" as const, onClick: (event: { currentTarget: HTMLElement }) => sheet.show(path, event.currentTarget) });
  const bodies: Record<string, { name: string; body: ReactNode }> = {
    "/account-profile": { name: t.profile, body: <ProfileSheet /> },
    "/language": { name: t.language, body: <Screen intro={<Title>{t.language}</Title>} actions={<LanguageList onSame={sheet.close} />} /> },
    "/how": { name: copy.meta.how, body: <HowSheet /> },
  };
  const shown = bodies[sheet.view?.path ?? ""];
  return (
    <>
      <Page back="place">
        <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col gap-4 lg:flex-none lg:gap-5 lg:pt-4">
          <Title>{t.title}</Title>
          <div className={LIST}>
            <button type="button" data-testid="settings-profile" {...opens("/account-profile")} className={ROW}>
              <Glyph name="profile" />
              {t.profile}
              <RowEnd leads />
            </button>
          </div>
          <div className={LIST}>
            <button type="button" role="switch" aria-checked={now === "dark"} data-testid="settings-theme" onClick={turn} className={ROW}>
              <Glyph name="night" />
              {t.dark}
              <Switch on={now === "dark"} />
            </button>
            <button type="button" data-testid="settings-language" {...opens("/language")} className={ROW}>
              <Glyph name="language" />
              {t.language}
              <RowEnd value={LOCALE_NAME[locale]} leads />
            </button>
          </div>
          <div className={LIST}>
            <button type="button" data-testid="go-how" {...opens("/how")} className={ROW}>
              <Glyph name="how" />
              {copy.account.strip.title}
              <RowEnd leads />
            </button>
            <Row href="/about" icon="read" name={copy.meta.about} testId="settings-about" />
          </div>
          <section className="flex flex-col gap-2">
            <h2 className="text-small font-semibold text-muted">{t.check}</h2>
            <div className={LIST}>
              <Row href="/proof" icon="proof" name={t.proof} testId="settings-proof" />
              <Row href="/accounts" icon="activity" name={t.accounts} testId="settings-accounts" />
              <Row href="/break-it" icon="breakIt" name={t.breakIt} testId="settings-break-it" />
              <Row href="/advanced" icon="tools" name={t.advanced} testId="settings-advanced" />
            </div>
          </section>
          <TestBonds />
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

/** Free test bonds, for whoever wants more to try with. The first screens go through test USDC and the desk: this is the only place that gives bonds for nothing. */
function TestBonds() {
  const { copy } = useCopy();
  const { mode, account, snapshot } = usePotosi();
  const { bonds } = useFigures();
  const held = snapshot?.account;
  if (!bondsFromFaucet(mode) || account === null || !held || held.address !== account) return null;
  const statement = statementOf(held, snapshot.price);
  return (
    <section className="flex flex-col gap-2" data-testid="settings-test-bonds">
      <div className="flex items-baseline justify-between gap-3 text-small text-muted">
        <h2 className="font-semibold">{copy.account.trial.title}</h2>
        <span className="numeric" data-testid="settings-bonds">
          {bonds(statement.bonds)}
        </span>
      </div>
      <div className={LIST}>
        <TestBondsButton statement={statement} look="setting" />
      </div>
    </section>
  );
}

/** On or off, drawn: a square that stands at one end or the other, with no curve. */
const Switch = ({ on }: { on: boolean }) => (
  <span aria-hidden="true" className={`ml-auto flex h-7 w-[52px] shrink-0 items-center border border-edge p-[3px] ${on ? "bg-ink" : "bg-line"}`}>
    <span className={`size-5 border border-edge motion-safe:transition-transform ${on ? "translate-x-6 bg-paper" : "bg-surface"}`} />
  </span>
);

const Row = ({ href, icon, name, testId }: { href: string; icon: IconName; name: string; testId: string }) => (
  <Link href={href} data-testid={testId} className={ROW}>
    <Glyph name={icon} />
    {name}
    <RowEnd leads />
  </Link>
);
