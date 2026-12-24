/**
 * The bond's issuer rules and what a change in them means for the vault.
 * Pure logic: no network, no files. Erasable TypeScript only, because
 * scripts/watch-issuer.ts runs it directly with `node`.
 */

/** A rule is `null` when the source it was read from does not expose it. */
export interface Rules {
  authRequired: boolean | null;
  revocable: boolean | null;
  immutable: boolean | null;
  clawbackEnabled: boolean | null;
  vaultFrozen: boolean | null;
}

export type RuleName = keyof Rules;

export type Severity = "act-now" | "warning" | "info";

export interface Change {
  rule: RuleName;
  from: boolean;
  to: boolean;
  severity: Severity;
  meaning: string;
}

export const RULE_LABELS: Record<RuleName, string> = {
  authRequired: "authorization required",
  revocable: "authorization revocable",
  immutable: "flags immutable",
  clawbackEnabled: "clawback enabled",
  vaultFrozen: "vault frozen",
};

export const RULE_NAMES = Object.keys(RULE_LABELS) as RuleName[];

interface Effect {
  severity: Severity;
  meaning: string;
}

const EFFECTS: Record<RuleName, { on: Effect; off: Effect }> = {
  authRequired: {
    on: {
      severity: "act-now",
      meaning:
        "Authorization is now required, so the vault may be unable to receive or return bonds: turn on exit-only mode.",
    },
    off: {
      severity: "info",
      meaning:
        "Authorization is no longer required, so the vault can hold and move bonds without the issuer's approval.",
    },
  },
  revocable: {
    on: {
      severity: "warning",
      meaning: "The issuer can now revoke authorization, which would freeze the vault's bonds.",
    },
    off: {
      severity: "info",
      meaning: "The issuer can no longer revoke an authorization it has given.",
    },
  },
  immutable: {
    on: {
      severity: "warning",
      meaning:
        "The issuer's flags can never change again, so whatever they allow against the vault is now permanent.",
    },
    off: {
      severity: "warning",
      meaning:
        "Immutable flags became changeable, which Stellar does not allow: check that the monitor reads the right account and network.",
    },
  },
  clawbackEnabled: {
    on: {
      severity: "act-now",
      meaning:
        "Clawback is now enabled, so collateral in holdings opened from now on can be taken back by the issuer.",
    },
    off: {
      severity: "info",
      meaning:
        "Clawback is now disabled for new holdings, but a holding opened while it was enabled may still be clawed back.",
    },
  },
  vaultFrozen: {
    on: {
      severity: "act-now",
      meaning: "The vault is frozen: bonds cannot move; minting must stop, repaying continues.",
    },
    off: {
      severity: "info",
      meaning: "The vault is no longer frozen, so its bonds can move again.",
    },
  },
};

/** The `flags` object of a Horizon account resource. */
const HORIZON_FLAGS = {
  authRequired: "auth_required",
  revocable: "auth_revocable",
  immutable: "auth_immutable",
  clawbackEnabled: "auth_clawback_enabled",
} as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads the rules from the body of `GET /accounts/{issuer}`. */
export function parseHorizonFlags(json: unknown): Rules {
  if (!isObject(json) || !isObject(json.flags)) {
    throw new Error("malformed Horizon account: there is no `flags` object");
  }
  const flags = json.flags;
  const read = (name: string): boolean => {
    const value = flags[name];
    if (typeof value !== "boolean") {
      throw new Error(`malformed Horizon account: flags.${name} is not true or false`);
    }
    return value;
  };
  return {
    authRequired: read(HORIZON_FLAGS.authRequired),
    revocable: read(HORIZON_FLAGS.revocable),
    immutable: read(HORIZON_FLAGS.immutable),
    clawbackEnabled: read(HORIZON_FLAGS.clawbackEnabled),
    vaultFrozen: null,
  };
}

/**
 * The changes between two snapshots. A rule unknown on either side is never a
 * change. With no previous snapshot there is nothing to compare.
 */
export function diffRules(previous: Rules | null, current: Rules): Change[] {
  if (!previous) return [];
  const changes: Change[] = [];
  for (const rule of RULE_NAMES) {
    const from = previous[rule];
    const to = current[rule];
    if (from === null || to === null || from === to) continue;
    changes.push({ rule, from, to, ...EFFECTS[rule][to ? "on" : "off"] });
  }
  return changes;
}

/** The snapshot to store: a rule that was not read keeps its last known value. */
export function mergeRules(previous: Rules | null, current: Rules): Rules {
  const merged = { ...current };
  for (const rule of RULE_NAMES) merged[rule] ??= previous?.[rule] ?? null;
  return merged;
}

/** 2 when any change needs action now, otherwise 0. Errors exit 1 in the script. */
export function exitCodeFor(changes: Change[]): 0 | 2 {
  return changes.some((change) => change.severity === "act-now") ? 2 : 0;
}

/** Checks a stored snapshot, so a damaged state file is never read as "no change". */
export function parseRules(json: unknown): Rules {
  if (!isObject(json)) throw new Error("the stored rules are not an object");
  const rules = {} as Rules;
  for (const rule of RULE_NAMES) {
    const value = json[rule];
    if (value !== null && typeof value !== "boolean") {
      throw new Error(`the stored rule "${rule}" is not true, false or null`);
    }
    rules[rule] = value;
  }
  return rules;
}
