import { describe, expect, it } from "vitest";
import {
  diffRules,
  exitCodeFor,
  mergeRules,
  parseHorizonFlags,
  parseRules,
  RULE_NAMES,
  type RuleName,
  type Rules,
  type Severity,
} from "../../scripts/lib/issuer-rules";

const OFF: Rules = {
  authRequired: false,
  revocable: false,
  immutable: false,
  clawbackEnabled: false,
  vaultFrozen: false,
};

const UNKNOWN: Rules = {
  authRequired: null,
  revocable: null,
  immutable: null,
  clawbackEnabled: null,
  vaultFrozen: null,
};

/** A simulated `GET /accounts/{issuer}` body, reduced to the parts that matter. */
function account(flags: Record<string, unknown> = {}) {
  return {
    account_id: `G${"A".repeat(55)}`,
    flags: {
      auth_required: false,
      auth_revocable: false,
      auth_immutable: false,
      auth_clawback_enabled: false,
      ...flags,
    },
  };
}

const CASES: [RuleName, boolean, Severity, string][] = [
  [
    "authRequired",
    true,
    "act-now",
    "Authorization is now required, so the vault may be unable to receive or return bonds: turn on exit-only mode.",
  ],
  [
    "authRequired",
    false,
    "info",
    "Authorization is no longer required, so the vault can hold and move bonds without the issuer's approval.",
  ],
  [
    "revocable",
    true,
    "warning",
    "The issuer can now revoke authorization, which would freeze the vault's bonds.",
  ],
  ["revocable", false, "info", "The issuer can no longer revoke an authorization it has given."],
  [
    "immutable",
    true,
    "warning",
    "The issuer's flags can never change again, so whatever they allow against the vault is now permanent.",
  ],
  [
    "immutable",
    false,
    "warning",
    "Immutable flags became changeable, which Stellar does not allow: check that the monitor reads the right account and network.",
  ],
  [
    "clawbackEnabled",
    true,
    "act-now",
    "Clawback is now enabled, so collateral in holdings opened from now on can be taken back by the issuer.",
  ],
  [
    "clawbackEnabled",
    false,
    "info",
    "Clawback is now disabled for new holdings, but a holding opened while it was enabled may still be clawed back.",
  ],
  [
    "vaultFrozen",
    true,
    "act-now",
    "The vault is frozen: bonds cannot move; minting must stop, repaying continues.",
  ],
  ["vaultFrozen", false, "info", "The vault is no longer frozen, so its bonds can move again."],
];

describe("parseHorizonFlags", () => {
  it("reads the four flags and leaves the vault freeze unknown", () => {
    const rules = parseHorizonFlags(account({ auth_required: true, auth_clawback_enabled: true }));
    expect(rules).toEqual({
      authRequired: true,
      revocable: false,
      immutable: false,
      clawbackEnabled: true,
      vaultFrozen: null,
    });
  });

  it.each([
    ["null", null],
    ["a string", "flags"],
    ["an array", []],
    ["an account without flags", { account_id: "G" }],
    ["a Horizon error", { status: 404, title: "Resource Missing" }],
    ["flags that are not an object", { flags: true }],
  ])("rejects %s", (_, body) => {
    expect(() => parseHorizonFlags(body)).toThrow("there is no `flags` object");
  });

  it.each(["auth_required", "auth_revocable", "auth_immutable", "auth_clawback_enabled"])(
    "rejects a missing or non boolean %s",
    (name) => {
      for (const value of [undefined, null, "false", 0]) {
        expect(() => parseHorizonFlags(account({ [name]: value }))).toThrow(`flags.${name}`);
      }
    },
  );
});

describe("diffRules", () => {
  it.each(CASES)("%s becoming %s is one %s change", (rule, to, severity, meaning) => {
    const changes = diffRules({ ...OFF, [rule]: !to }, { ...OFF, [rule]: to });
    expect(changes).toEqual([{ rule, from: !to, to, severity, meaning }]);
    expect(exitCodeFor(changes)).toBe(severity === "act-now" ? 2 : 0);
  });

  it("covers every rule in both directions", () => {
    expect(CASES.map(([rule, to]) => `${rule}:${to}`).sort()).toEqual(
      RULE_NAMES.flatMap((rule) => [`${rule}:false`, `${rule}:true`]).sort(),
    );
  });

  it("reports several flags changing at once", () => {
    const current = parseHorizonFlags(
      account({ auth_required: true, auth_revocable: true, auth_clawback_enabled: true }),
    );
    const changes = diffRules(parseHorizonFlags(account()), current);
    expect(changes.map((change) => change.rule)).toEqual([
      "authRequired",
      "revocable",
      "clawbackEnabled",
    ]);
    expect(exitCodeFor(changes)).toBe(2);
  });

  it("reports nothing when nothing changed", () => {
    const changes = diffRules(OFF, { ...OFF });
    expect(changes).toEqual([]);
    expect(exitCodeFor(changes)).toBe(0);
  });

  it("reports nothing on the first run, even with rules already on", () => {
    expect(diffRules(null, { ...OFF, vaultFrozen: true })).toEqual([]);
  });

  it("never reports a change for a rule that is unknown on either side", () => {
    const on: Rules = {
      authRequired: true,
      revocable: true,
      immutable: true,
      clawbackEnabled: true,
      vaultFrozen: true,
    };
    for (const known of [OFF, on]) {
      expect(diffRules(known, UNKNOWN)).toEqual([]);
      expect(diffRules(UNKNOWN, known)).toEqual([]);
    }
  });

  it("reports a vault freeze and then the unfreeze", () => {
    const frozen = { ...OFF, vaultFrozen: true };
    const freeze = diffRules(OFF, frozen);
    expect(freeze.map((change) => [change.severity, change.to])).toEqual([["act-now", true]]);
    expect(exitCodeFor(freeze)).toBe(2);

    const unfreeze = diffRules(frozen, OFF);
    expect(unfreeze.map((change) => [change.severity, change.to])).toEqual([["info", false]]);
    expect(exitCodeFor(unfreeze)).toBe(0);
  });
});

describe("mergeRules", () => {
  it("keeps the last known value of a rule that was not read", () => {
    const stored = mergeRules(OFF, { ...UNKNOWN, authRequired: true });
    expect(stored).toEqual({ ...OFF, authRequired: true });
    expect(diffRules(stored, { ...stored, vaultFrozen: true })).toHaveLength(1);
  });

  it("stores the current rules on the first run", () => {
    expect(mergeRules(null, UNKNOWN)).toEqual(UNKNOWN);
  });
});

describe("parseRules", () => {
  it("accepts a stored snapshot", () => {
    const rules = { ...UNKNOWN, authRequired: false };
    expect(parseRules(JSON.parse(JSON.stringify(rules)))).toEqual(rules);
  });

  it.each([null, "x", {}, { ...OFF, vaultFrozen: "no" }])("rejects %j", (stored) => {
    expect(() => parseRules(stored)).toThrow();
  });
});
