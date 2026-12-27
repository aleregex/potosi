"use client";

import Link from "next/link";
import { useId } from "react";
import { useCopy } from "@/app/copy";
import { ACTION_GROUPS, ACTION_PATH } from "@/app/ui/frame";
import type { AccountAction, Activity, Missing, Statement } from "@/lib/potosi";
import { BUTTON, BUTTON_SHAPE } from "./action-button";
import { TestBondsButton, useBondSource } from "./test-bonds";

const ACTION_TEST_ID: Record<AccountAction, string> = { deposit: "go-deposit", withdraw: "go-withdraw", get: "go-get", giveBack: "go-give-back" };

/**
 * What a person does with an account, two by two: bonds in and out, dollars out
 * and back. All four can be pressed in every state: the screen of one that has
 * nothing to do yet says so and offers what changes it. `main` is in ink.
 */
export function AccountActions({ missing, main }: { missing: Record<AccountAction, Missing | null>; main: AccountAction }) {
  const { copy } = useCopy();
  const id = useId();
  const t = copy.account;
  const stopped = missing.deposit === "stopped";
  const help = {
    bonds: stopped ? t.notNow.stopped : t.groups.bonds.help,
    dollars: stopped ? t.notNow.onlyBack : missing.get === "price" ? t.notNow.price : t.groups.dollars.help,
  };
  return (
    <div data-testid="account-actions" className="flex flex-col gap-2.5 lg:gap-6">
      {ACTION_GROUPS.map(({ group, actions }) => (
        <section key={group} aria-labelledby={`${id}-${group}`} data-testid={`group-${group}`} className="flex flex-col gap-1 lg:gap-2">
          <h2 id={`${id}-${group}`} className="font-serif text-[17px] font-semibold leading-[1.2] lg:text-[20px]">
            {t.groups[group].title}
          </h2>
          <div className="grid grid-cols-2 gap-2.5">
            {actions.map((action) => (
              <Link key={action} href={ACTION_PATH[action]} data-testid={ACTION_TEST_ID[action]} className={`${BUTTON_SHAPE} ${action === main ? BUTTON.action : BUTTON.otherAction}`}>
                {t.actions[action]}
              </Link>
            ))}
          </div>
          <p className="text-[13px] leading-[1.35] text-muted lg:text-pretty" data-testid={`help-${group}`}>
            {help[group]}
          </p>
        </section>
      ))}
    </div>
  );
}

/**
 * Where bonds come from, apart from the actions: test ones from a faucet, a
 * thousand at a time while it still has some for this account, or, where there
 * is none, that they are bought.
 */
export function BondSource({ statement, operations }: { statement: Statement; operations: readonly Activity[] | null }) {
  const { copy } = useCopy();
  const { faucet, left, text } = useBondSource(operations);
  const t = copy.account.trial;
  if (!faucet && statement.bonds > 0n) return null;
  return (
    <section data-testid="bond-source" className="flex flex-col gap-2 border-t border-line pt-2 lg:mt-4 lg:gap-2.5 lg:pt-5">
      <div className="text-[13px] leading-[1.35] text-muted lg:text-pretty">
        <h2 className="inline font-semibold text-ink">{faucet ? t.title : t.buyTitle}</h2>{" "}
        <p data-testid="where-bonds-come-from" className="inline">
          {text}
        </p>
      </div>
      {left ? <TestBondsButton statement={statement} look="outlined" /> : null}
    </section>
  );
}
