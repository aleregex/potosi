import { render, screen, type RenderResult } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { CopyProvider } from "@/app/copy";
import { PotosiProvider } from "@/app/potosi-provider";
import { COPY } from "@/lib/i18n/load";
import {
  MockClient,
  MockWorld,
  PotosiError,
  SCALE,
  mockBackend,
  type Address,
  type Backend,
  type Locale,
  type Operation,
  type PotosiClient,
  type Receipt,
} from "@/lib/potosi";

export const TEST_ACCOUNT: Address = "demo-TEST";
export const units = (whole: number) => BigInt(whole) * SCALE;

export type Scenario = "empty" | "normal" | "frozen";

/**
 * A seeded world with the test account in one of the three states every
 * screen must render: an empty position, a normal one and a frozen one.
 */
export function worldFor(scenario: Scenario): MockWorld {
  const world = new MockWorld();
  world.faucet(TEST_ACCOUNT);
  if (scenario !== "empty") {
    world.execute(TEST_ACCOUNT, { kind: "deposit", user: TEST_ACCOUNT, amount: units(1_000) });
    world.execute(TEST_ACCOUNT, { kind: "mint", user: TEST_ACCOUNT, amount: units(500) });
  }
  if (scenario === "frozen") {
    world.issuerFreeze(TEST_ACCOUNT);
    world.execute("anyone", { kind: "sync_freeze", user: TEST_ACCOUNT });
  }
  return world;
}

/** Renders a screen inside the provider, signed in as the test account unless `account` is null. */
export function renderScreen(
  ui: ReactElement,
  options: { world?: MockWorld; backend?: Backend; scenario?: Scenario; account?: Address | null; locale?: Locale } = {},
): RenderResult & { world: MockWorld } {
  const world = options.world ?? worldFor(options.scenario ?? "normal");
  const account = options.account === null ? undefined : (options.account ?? TEST_ACCOUNT);
  const result = render(
    <CopyProvider locale={options.locale ?? "en"} copy={COPY[options.locale ?? "en"]}>
      <PotosiProvider world={world} backend={options.backend} account={account}>
        {ui}
      </PotosiProvider>
    </CopyProvider>,
  );
  return Object.assign(result, { world });
}

/** A backend that behaves like a real network: nothing finishes until the test says so. */
export interface SlowBackend {
  backend: Backend;
  world: MockWorld;
  /** Lets the pending `enter` finish, or makes it fail. */
  finish: () => void;
  fail: (error: Error) => void;
  /** Lets the pending submission through, or makes it fail. */
  release: (error?: Error) => void;
  breakReads: (broken: boolean) => void;
  entries: () => number;
  submissions: () => number;
}

function gate() {
  let open!: () => void;
  let refuse!: (error: Error) => void;
  const opened = new Promise<void>((resolve, reject) => {
    open = resolve;
    refuse = reject;
  });
  return { opened, open, refuse };
}

/** The simulated rules presented as testnet, with delays and failures under the test's control. */
export function slowBackend(): SlowBackend {
  const world = new MockWorld();
  const mock = mockBackend(world);
  let entering = gate();
  let sending = gate();
  let entries = 0;
  let submissions = 0;
  let broken = false;

  class SlowClient extends MockClient {
    override as(signer: Address): PotosiClient {
      return new SlowClient(world, signer);
    }
    override async price() {
      if (broken) throw new PotosiError("NetworkUnavailable");
      return super.price();
    }
    override async submit(operation: Operation): Promise<Receipt> {
      submissions += 1;
      // The story runs several operations in a row; only the action panel is held back.
      if (this.signer === "me") {
        await sending.opened;
        sending = gate();
      }
      return super.submit(operation);
    }
  }

  return {
    world,
    backend: {
      ...mock,
      mode: "testnet",
      demo: null,
      client: (account) => new SlowClient(world, account ?? "visitor"),
      enter: async (bonds) => {
        entries += 1;
        try {
          await entering.opened;
        } finally {
          entering = gate();
        }
        return mock.enter(bonds);
      },
    },
    finish: () => entering.open(),
    fail: (error) => entering.refuse(error),
    release: (error) => (error ? sending.refuse(error) : sending.open()),
    breakReads: (value) => {
      broken = value;
    },
    entries: () => entries,
    submissions: () => submissions,
  };
}

/** Goes one step on in a form (`name` as in its test ids). Nothing is sent. */
export const goOn = async (name: string): Promise<void> => userEvent.click(await screen.findByTestId(`${name}-continue`));

/** From the amount to the summary, and the one press that sends it. */
export async function confirmIt(name: string): Promise<void> {
  await goOn(name);
  await userEvent.click(await screen.findByTestId(`${name}-submit`));
}
