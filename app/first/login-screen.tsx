"use client";

import { useRouter } from "next/navigation";
import { startTransition, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useCopy } from "@/app/copy";
import { usePotosi } from "@/app/potosi-provider";
import { Header } from "@/app/ui/frame";
import { GoogleLetter, Glyph, Mark, Striking } from "@/app/ui/icons";
import { TestBand } from "@/app/ui/network-bar";
import { isPotosiError, type PollarSignIn, type PollarStep, type PollarWallet } from "@/lib/potosi";
import { OneProblem } from "./action-button";
import { AppWays, TestEntry } from "./app-ways";
import { BUTTON, BUTTON_SHAPE, failureText } from "./button-look";
import { HeroPicture } from "./hero-picture";
import { Note } from "./parts";
import { CENTERED, HEADLINE, Steps } from "./progress";

/**
 * Where one enters: the Villa Imperial at one side and the ways in at the
 * other, all in the first view. With a key of Pollar's they are Google, the
 * visitor's own wallet and a passkey, and entering without any of them. Without
 * it they are the app's own (app-ways.tsx).
 */
export function LoginScreen() {
  const { copy } = useCopy();
  const { mode, client, account, withPollar } = usePotosi();
  const router = useRouter();
  // Entering makes the account before its screen is there, and this one stays until then.
  const [entering, setEntering] = useState(false);
  useLayoutEffect(() => () => setEntering(false), []);
  const inside = client !== null && account !== null && !entering;
  useEffect(() => {
    if (inside) router.replace("/account");
  }, [router, inside]);

  return (
    <>
      <TestBand />
      <div className={`flex flex-col leading-[1.3] ${mode === "mainnet" ? "min-h-svh" : "min-h-[calc(100svh-2rem-1px)]"} lg:grid lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]`}>
        <div className="flex flex-1 flex-col px-5 pb-6 pt-5 lg:order-2 lg:px-10 lg:pb-10">
          <Header />
          <div className="mx-auto w-full max-w-[270px] py-1 min-[390px]:max-w-[300px] lg:hidden [@media(max-height:780px)]:max-w-[240px] [@media(max-height:680px)]:max-w-[180px]">
            <HeroPicture />
          </div>
          <main className="mx-auto flex w-full max-w-[400px] flex-1 flex-col gap-4 lg:justify-center lg:gap-6 lg:py-8">
            <OneProblem>{withPollar ? <Ways onEntering={setEntering} /> : <Own onEntering={setEntering} />}</OneProblem>
          </main>
        </div>
        <aside className="relative hidden flex-col justify-center gap-[clamp(8px,3vh,36px)] overflow-hidden border-r border-edge px-[clamp(24px,3vw,64px)] py-10 lg:order-1 lg:flex">
          <HeroPicture className="mx-auto max-w-[calc((100svh-15rem)*4/3)]" />
          <p className="mx-auto max-w-[520px] text-balance text-center font-serif text-[clamp(26px,2.3vw,38px)] font-semibold leading-[1.15]">{copy.footer.line}</p>
        </aside>
      </div>
    </>
  );
}

function Head() {
  const { copy } = useCopy();
  const { ended } = usePotosi();
  return (
    <div className="flex flex-col gap-2 text-center lg:text-left">
      <h1 className="text-wrap font-serif text-[30px] font-semibold leading-[1.1] lg:text-[clamp(38px,3vw,50px)]">{copy.login.title}</h1>
      {ended ? (
        <p data-testid="login-ended" className="border border-edge bg-surface px-3.5 py-2.5 text-left text-small leading-[1.4]">
          {copy.login.ended}
        </p>
      ) : null}
    </div>
  );
}

const Where = () => {
  const { copy } = useCopy();
  const { mode } = usePotosi();
  return (
    <p className="text-center text-note leading-[1.4] text-muted" data-testid="enter-note">
      {mode === "mock" ? copy.enter.simulated : copy.enter.network}
    </p>
  );
};

/** The app's own ways in, where there is no key of Pollar's. */
function Own({ onEntering }: { onEntering: (entering: boolean) => void }) {
  return (
    <>
      <Head />
      <div className="flex flex-col gap-2.5">
        <AppWays onEntering={onEntering} />
      </div>
      <Where />
    </>
  );
}

type View = { name: "ways" | "wallets" | "passkeys" } | { name: "working"; what: PollarSignIn; step: PollarStep } | { name: "failed"; what: PollarSignIn; error: unknown };

/** The steps a person goes through in each way in, in order. The others are moments of these. */
const PATHS = { google: ["google", "creating"], wallet: ["wallet", "signature", "creating"], passkey: ["passkey", "creating"] } as const;
/** What waits for the person, and not for a machine. */
const THEIRS: readonly PollarStep[] = ["google", "wallet", "signature", "passkey"];
/** Somebody thought it over, or left it: nothing failed. */
const CALM = ["SignInCancelled", "PasskeyCancelled", "WalletDeclined", "SignatureDeclined"];

function Ways({ onEntering }: { onEntering: (entering: boolean) => void }) {
  const { pollar } = usePotosi();
  const router = useRouter();
  const [view, setView] = useState<View>({ name: "ways" });
  const box = useRef<HTMLDivElement>(null);
  const turn = useRef(0);

  // Loaded before the press: a browser lets a page open Google's window only right after one.
  const load = pollar?.load;
  useEffect(() => void load?.().catch(() => {}), [load]);

  // What was pressed is gone: the keyboard and the reading go on from the new part.
  const shown = useRef(view.name);
  useEffect(() => {
    if (shown.current !== view.name) box.current?.focus({ preventScroll: true });
    shown.current = view.name;
  }, [view.name]);

  const cancel = pollar?.cancel;
  // Leaving the page leaves the sign-in too. The next visit begins at the ways in.
  useLayoutEffect(
    () => () => {
      turn.current += 1;
      setView({ name: "ways" });
    },
    [],
  );
  useEffect(() => () => cancel?.(), [cancel]);

  const enter = async (what: PollarSignIn) => {
    if (!pollar) return;
    const mine = (turn.current += 1);
    const here = () => mine === turn.current;
    onEntering(true);
    setView({ name: "working", what, step: "opening" });
    try {
      await pollar.signIn(what, (step) => here() && setView({ name: "working", what, step }));
      if (here()) startTransition(() => router.push("/account"));
    } catch (error) {
      if (!here()) return;
      onEntering(false);
      setView({ name: "failed", what, error });
    }
  };
  const back = () => {
    turn.current += 1;
    onEntering(false);
    setView({ name: "ways" });
  };

  return (
    <div ref={box} tabIndex={-1} data-testid="login" data-view={view.name} className="flex flex-col gap-4 !outline-none lg:gap-6">
      {view.name === "ways" ? (
        <Choices ready={pollar !== null} enter={enter} show={(name) => setView({ name })} onEntering={onEntering} />
      ) : view.name === "wallets" ? (
        <Wallets enter={enter} back={back} />
      ) : view.name === "passkeys" ? (
        <Passkeys enter={enter} back={back} />
      ) : view.name === "working" ? (
        <Working
          what={view.what}
          step={view.step}
          cancel={() => {
            pollar?.cancel();
            back();
          }}
        />
      ) : view.name === "failed" ? (
        <Failed error={view.error} again={() => void enter(view.what)} back={back} />
      ) : null}
    </div>
  );
}

const Way = ({ look, testId, onClick, disabled = false, children }: { look: keyof typeof BUTTON; testId: string; onClick: () => void; disabled?: boolean; children: ReactNode }) => (
  <button type="button" data-testid={testId} aria-disabled={disabled || undefined} onClick={disabled ? undefined : onClick} className={`${BUTTON_SHAPE} ${BUTTON[look]} aria-disabled:cursor-default`}>
    {children}
  </button>
);

function Choices({ ready, enter, show, onEntering }: { ready: boolean; enter: (what: PollarSignIn) => void; show: (name: "wallets" | "passkeys") => void; onEntering: (entering: boolean) => void }) {
  const { copy } = useCopy();
  const t = copy.login;
  return (
    <>
      <Head />
      <div className="flex flex-col gap-2.5">
        <Way look="primary" testId="enter-google" disabled={!ready} onClick={() => enter({ way: "google" })}>
          <span className="grid size-8 place-items-center bg-white dark:bg-transparent">
            <GoogleLetter />
          </span>
          {t.google}
        </Way>
        <p className="flex items-center gap-3 text-note text-muted before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">{t.or}</p>
        <Way look="outlined" testId="enter-wallets" disabled={!ready} onClick={() => show("wallets")}>
          <Glyph name="wallet" />
          {t.wallet}
        </Way>
        <Way look="outlined" testId="enter-passkeys" disabled={!ready} onClick={() => show("passkeys")}>
          <Glyph name="fingerprint" />
          {t.passkey}
        </Way>
        <Note className="lg:!text-center">{t.apart}</Note>
      </div>
      <div className="flex flex-col border-t border-line pt-2">
        <TestEntry quiet onEntering={onEntering} />
      </div>
      <Where />
    </>
  );
}

const SUBTITLE = "text-balance font-serif text-title font-semibold leading-[1.15] lg:text-[30px]";

const Back = ({ onClick }: { onClick: () => void }) => {
  const { copy } = useCopy();
  return (
    <Way look="plain" testId="login-back" onClick={onClick}>
      {copy.login.back}
    </Way>
  );
};

function Wallets({ enter, back }: { enter: (what: PollarSignIn) => void; back: () => void }) {
  const { copy } = useCopy();
  const { pollar } = usePotosi();
  const [found, setFound] = useState<PollarWallet[] | "looking" | { error: unknown }>("looking");
  const t = copy.login.wallets;
  const wallets = pollar?.wallets;
  const look = useCallback(() => wallets?.().then(setFound, (error: unknown) => setFound({ error })), [wallets]);
  useEffect(() => void look(), [look]);
  const problem = Array.isArray(found) ? (found.length === 0 ? copy.errors.WalletMissing : null) : found === "looking" ? null : failureText(found.error, copy.errors);
  return (
    <>
      <h1 className={SUBTITLE}>{t.title}</h1>
      {found === "looking" ? (
        <p role="status" className="text-body text-muted">
          {t.looking}
        </p>
      ) : problem !== null ? (
        <>
          <p role="alert" data-testid="login-no-wallet" className="text-body leading-[1.45] text-muted">
            {problem}
          </p>
          <Way
            look="outlined"
            testId="login-look-again"
            onClick={() => {
              setFound("looking");
              void look();
            }}
          >
            {t.again}
          </Way>
        </>
      ) : (
        <ul className="divide-y divide-line border border-edge" data-testid="login-wallets">
          {(found as PollarWallet[]).map(({ id, name, icon }) => (
            <li key={id}>
              <Way look="row" testId={`login-wallet-${id}`} onClick={() => enter({ way: "wallet", id })}>
                {icon === "" ? (
                  <Glyph name="wallet" className="size-6" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- the wallet's own picture, from an address it gives
                  <img src={icon} alt="" width={24} height={24} className="size-6 object-contain" />
                )}
                {name}
              </Way>
            </li>
          ))}
        </ul>
      )}
      <Back onClick={back} />
    </>
  );
}

function Passkeys({ enter, back }: { enter: (what: PollarSignIn) => void; back: () => void }) {
  const { copy } = useCopy();
  const t = copy.login.passkeys;
  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className={SUBTITLE}>{t.title}</h1>
        <p className="text-pretty text-body leading-[1.45] text-muted">{t.text}</p>
      </div>
      <div className="flex flex-col gap-2.5">
        <Way look="solid" testId="enter-passkey-have" onClick={() => enter({ way: "passkey", create: false })}>
          <Glyph name="fingerprint" />
          {t.have}
        </Way>
        <Way look="outlined" testId="enter-passkey-create" onClick={() => enter({ way: "passkey", create: true })}>
          <Glyph name="buy" />
          {t.create}
        </Way>
        <Note className="lg:!text-center">{t.note}</Note>
      </div>
      <Back onClick={back} />
    </>
  );
}

function Working({ what, step, cancel }: { what: PollarSignIn; step: PollarStep; cancel: () => void }) {
  const { copy } = useCopy();
  const t = copy.login;
  const path: readonly (keyof typeof t.steps)[] = PATHS[what.way];
  const at = step === "opening" ? 0 : step === "entering" ? path.length - 1 : Math.max(0, path.indexOf(step));
  const waits = THEIRS.includes(step);
  const { states } = copy.progress;
  return (
    <>
      <div className={CENTERED}>
        <Striking className="mb-3 h-16 w-[50px]" />
        <div role="status" className={CENTERED} data-testid="login-now" data-step={step}>
          <h1 className={HEADLINE}>{t.now[step].title}</h1>
          <p className="text-pretty text-body leading-[1.45] text-muted">{t.now[step].text}</p>
        </div>
      </div>
      <Steps
        at={path[at]}
        rows={path.map((name, index) => ({
          name: t.steps[name],
          state: index < at ? "done" : index === at ? "now" : "next",
          said: index < at ? states.done : index > at ? states.next : waits ? t.waiting : copy.common.working,
        }))}
      />
      <Way look="outlined" testId="login-cancel" onClick={cancel}>
        {t.cancel}
      </Way>
    </>
  );
}

function Failed({ error, again, back }: { error: unknown; again: () => void; back: () => void }) {
  const { copy } = useCopy();
  const t = copy.login;
  const calm = isPotosiError(error) && CALM.includes(error.errorName);
  return (
    <>
      <div role="alert" className={CENTERED} data-testid="login-problem" data-cancelled={calm || undefined}>
        <Mark name={calm ? "cancelled" : "failed"} className="mb-3 size-16" />
        <h1 className={HEADLINE}>{calm ? t.cancelled : t.failed}</h1>
        <p className="max-w-[340px] text-pretty text-body leading-[1.45] text-muted">{calm ? t.cancelledText : failureText(error, copy.errors)}</p>
      </div>
      <div className="flex flex-col gap-2.5">
        <Way look="primary" testId="login-again" onClick={again}>
          {copy.common.retry}
        </Way>
        <Way look="outlined" testId="login-other" onClick={back}>
          {t.other}
        </Way>
      </div>
    </>
  );
}
