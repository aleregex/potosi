/**
 * The issue GitHub opens with, in the language of the repository whatever
 * language the app is in. `pnpm testers:add` looks for the agreement word for
 * word, and again in every later check: once an issue holds it, do not change it.
 */
export const ISSUE = {
  title: "I tried Potosí on testnet",
  /** What the issue says while nobody agreed to be named. */
  tried: "I tried Potosí on testnet with this account.",
  agreement: "I tried Potosí on testnet with this account, and I agree to be named by my GitHub user name.",
};
