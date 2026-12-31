"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { LanguageRow, Leave } from "@/app/ui/frame";
import type { IconName } from "@/app/ui/icons";
import { ThemeRow } from "@/app/ui/theme";
import { BUTTON, BUTTON_SHAPE } from "./button-look";
import { Choice, HowSheet } from "./more-sheet";
import { Block, ButtonLink, Page, Title } from "./parts";
import { Sheet, useSheet } from "./sheet";

const HOW = "/how";
const shows = (path: string) => path === HOW;

/** Who is here, how the app looks, and the way to everything that is not done every day. */
export function ProfileScreen() {
  const { copy } = useCopy();
  const { client, account, ended } = usePotosi();
  const sheet = useSheet(shows, "/profile");
  const t = copy.profile;
  // The profile is an account's: without one the visitor goes back to the first screen, or to where one enters when the session ended by itself.
  const router = useRouter();
  const nobody = client !== null && account === null;
  useEffect(() => {
    if (nobody) router.replace(ended ? "/login" : "/");
  }, [router, nobody, ended]);
  return (
    <>
      <Page leaves={false}>
        <main className="flex flex-1 flex-col gap-6 lg:grid lg:flex-none lg:grid-cols-2 lg:items-start lg:gap-x-12 lg:pt-8">
          <div className="lg:col-span-2">
            <Title>{t.title}</Title>
          </div>
          <div className="flex flex-col gap-6">
            <Group title={t.account}>
              {client === null ? (
                <div className="p-4">
                  <Block className="h-11 w-full" />
                </div>
              ) : account === null ? (
                <div className="flex flex-col gap-3 p-4">
                  <p className="text-body leading-[1.4] text-muted" data-testid="profile-none">
                    {t.none}
                  </p>
                  <ButtonLink href="/" look="solid" testId="profile-enter">
                    {t.enter}
                  </ButtonLink>
                </div>
              ) : (
                <Account address={account} />
              )}
            </Group>
            <Group title={t.settings}>
              <Setting name={t.theme}>
                <ThemeRow />
              </Setting>
              <Setting name={t.language}>
                <LanguageRow />
              </Setting>
            </Group>
          </div>
          <div className="flex flex-col gap-6">
            <Group title={t.understand}>
              <button type="button" data-testid="go-how" aria-haspopup="dialog" onClick={(event) => sheet.show(HOW, event.currentTarget)} className={`${BUTTON_SHAPE} ${BUTTON.row}`}>
                <Choice icon="how" name={copy.account.strip.title} leads />
              </button>
              <Row href="/yield" icon="yield" name={copy.account.how} testId="profile-yield" />
              <Row href="/about" icon="read" name={copy.meta.about} testId="profile-about" />
            </Group>
            <Group title={t.check}>
              <Row href="/proof" icon="proof" name={t.proof} testId="profile-proof" />
              <Row href="/accounts" icon="account" name={t.accounts} testId="profile-accounts" />
              <Row href="/break-it" icon="breakIt" name={t.breakIt} testId="profile-break-it" />
              <Row href="/advanced" icon="tools" name={t.advanced} testId="profile-advanced" />
            </Group>
          </div>
        </main>
      </Page>
      <Sheet state={sheet} label={copy.meta.how}>
        <HowSheet />
      </Sheet>
    </>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-small font-semibold text-muted">{title}</h2>
      <div className="divide-y divide-line border border-edge bg-surface">{children}</div>
    </section>
  );
}

const Row = ({ href, icon, name, testId }: { href: string; icon: IconName; name: string; testId: string }) => (
  <Link href={href} data-testid={testId} className={`${BUTTON_SHAPE} ${BUTTON.row}`}>
    <Choice icon={icon} name={name} leads />
  </Link>
);

const Setting = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="flex flex-col gap-2 p-4">
    <p className="text-small font-medium">{name}</p>
    {children}
  </div>
);

const POLLAR_KIND = { google: "google", wallet: "pollarWallet", passkey: "pollarPasskey" } as const;

/** The address in full, how one comes back to it, and the way out. */
function Account({ address }: { address: string }) {
  const { copy } = useCopy();
  const { mode, wallet, passkey, pollar } = usePotosi();
  const t = copy.profile;
  const text = useRef<HTMLParagraphElement>(null);
  const [state, setState] = useState<"ready" | "copied" | "byHand">("ready");

  useEffect(() => {
    if (state !== "copied") return;
    const timer = setTimeout(() => setState("ready"), 2_000);
    return () => clearTimeout(timer);
  }, [state]);

  async function copyIt() {
    try {
      // Missing outside a secure context, and refused by some browsers.
      await navigator.clipboard.writeText(address);
      setState("copied");
    } catch {
      if (text.current) window.getSelection()?.selectAllChildren(text.current);
      setState("byHand");
    }
  }

  return (
    <>
      <div className="flex flex-col gap-3 p-4">
        <p className="text-body font-medium" data-testid="profile-kind">
          {pollar?.active ? t.kinds[POLLAR_KIND[pollar.active]] : wallet?.active ? t.kinds.wallet : passkey?.active ? t.kinds.passkey : t.kinds.test}
        </p>
        {pollar?.active ? (
          <p className="text-small leading-[1.45] text-muted" data-testid="profile-custody">
            {t.through} {t.custody[pollar.active]}
          </p>
        ) : null}
        <p ref={text} className="code select-text break-all text-small leading-[1.5] text-muted" data-testid="profile-address">
          {address}
        </p>
        <button type="button" data-testid="profile-copy" onClick={() => void copyIt()} className={`${BUTTON_SHAPE} ${BUTTON.quiet}`}>
          <span aria-live="polite">{state === "copied" ? t.copied : t.copy}</span>
        </button>
        {state === "byHand" ? (
          <p role="status" className="text-note text-muted">
            {t.byHand}
          </p>
        ) : null}
      </div>
      <p className="flex min-h-12 items-center justify-between gap-3 px-4 text-body">
        <span className="text-muted">{t.network}</span>
        <span className="font-medium" data-testid="profile-network">
          {copy.header.network[mode]}
        </span>
      </p>
      <div className="px-4 py-1">
        <Leave />
      </div>
    </>
  );
}
