/**
 * Error codes shared by the mock and the contracts. The numbers are part of
 * the interface: the vault and price contracts return the same code for the
 * same rejection, and the Break It page checks them exactly.
 */
export const ErrorCode = {
  NotAuthorized: 1,
  InvalidAmount: 2,
  InsufficientBalance: 3,
  AboveLimit: 4,
  StalePrice: 5,
  PriceDeviation: 6,
  NotEnoughOracles: 7,
  PositionFrozen: 8,
  VaultFrozen: 9,
  InsufficientCollateral: 10,
  RepayExceedsDebt: 11,
  NotEnoughBacking: 12,
  AmountTooSmall: 13,
  InvalidRecipient: 14,
  AgentLimitExceeded: 15,
  AgentExpired: 16,
  FaucetCapReached: 17,
  InvalidReport: 18,
  ReportTooSoon: 19,
  NothingPending: 20,
  TooEarly: 21,
  ReporterSuspended: 22,
  // Token codes: the bond's library answers these.
  // The vault checks wallets itself, so from a vault call 100 means the vault is short of bonds.
  VaultShort: 100,
  InsufficientAllowance: 101,
  // Bond-only codes.
  AccountFrozen: 200,
  FaucetDisabled: 201,
  // Vault-only codes, numbered as in the vault contract (300 and up).
  Paused: 300,
  AccountCapExceeded: 301,
  TotalCapExceeded: 302,
  InvalidConfig: 303,
  MathOverflow: 304,
  TargetNotEligible: 305,
  NotClosable: 306,
  ReserveSufficient: 307,
  ExitOnly: 308,
  UnbookedLoss: 309,
  PtsiExists: 310,
  // Codes of the desk that sells test bonds (contracts/desk).
  DeskShort: 400,
  BelowMinimum: 401,
  // Client-side names. No contract returns them, so they all carry code 0.
  NotAvailable: 0,
  NoOffers: 0,
  AlreadySending: 0,
  NetworkUnavailable: 0,
  Unconfirmed: 0,
  TransactionRejected: 0,
  PasskeyCancelled: 0,
  PasskeyUnsupported: 0,
  PasskeyAccountMissing: 0,
  SponsorUnavailable: 0,
  SponsorRefused: 0,
  WalletMissing: 0,
  WalletDeclined: 0,
  WalletWrongNetwork: 0,
  SignInCancelled: 0,
  SignInUnavailable: 0,
  SignInEnded: 0,
  SignInRefused: 0,
  AccountNotReady: 0,
  FeeNotCovered: 0,
  SignatureDeclined: 0,
  PasskeyNotAccepted: 0,
} as const;

export type ErrorName = keyof typeof ErrorCode;
export type ErrorCodeValue = (typeof ErrorCode)[ErrorName];

/** One plain sentence per rejection. This is the text people see. */
export const ERROR_MESSAGES: Record<ErrorName, string> = {
  NotAuthorized: "This key is not allowed to do that.",
  InvalidAmount: "The amount must be greater than zero.",
  InsufficientBalance: "Not enough balance for this amount.",
  AboveLimit: "Above the current limit.",
  StalePrice: "The official price is more than 96 hours old, so getting new dollars is paused. Repaying still works.",
  PriceDeviation: "The official price, with interest added, and the price sources disagree by more than 0.50%, so getting dollars is paused. Repaying still works.",
  NotEnoughOracles: "Too few price sources are reporting a valid price.",
  PositionFrozen: "This account in the vault is frozen because the bond issuer froze or took back its locked bonds. It can still pay back.",
  VaultFrozen: "The bond issuer froze the vault, so bonds cannot move. Repaying still works.",
  InsufficientCollateral: "More than the bonds locked.",
  RepayExceedsDebt: "More than what you owe.",
  NotEnoughBacking: "Not enough bonds available to swap this amount right now.",
  AmountTooSmall: "The amount is too small to produce anything after rounding.",
  InvalidRecipient: "The recipient address is not valid.",
  AgentLimitExceeded: "Over the limit the owner set for this helper.",
  AgentExpired: "This helper's permission has ended.",
  VaultShort: "The vault no longer holds enough bonds to pay this: some were taken back and not replaced.",
  InsufficientAllowance: "The vault is not allowed to take that many bonds from the wallet. The owner has to approve them first.",
  FaucetCapReached: "This account already received its share of test bonds.",
  InvalidReport: "The price report was rejected.",
  ReportTooSoon: "The last official price is less than an hour old, so another one is not accepted yet.",
  NothingPending: "No change is waiting.",
  TooEarly: "This change was announced less than five days ago, so it cannot take effect yet.",
  ReporterSuspended: "The administrator stopped the price reports. They start again with the next change of rules.",
  AccountFrozen: "The bond issuer froze this wallet, so its bonds cannot move.",
  FaucetDisabled: "This bond does not hand out test tokens.",
  Paused: "Getting new dollars, payments and sales are paused by the administrator. Repaying and swapping PTSI for bonds still work.",
  AccountCapExceeded: "Above the most that one account may owe.",
  TotalCapExceeded: "Above the most that the whole system may issue.",
  InvalidConfig: "The vault was set up with values that are not valid.",
  MathOverflow: "The amount is too large to compute.",
  NotClosable: "This account in the vault was reported above 92% less than 24 hours ago.",
  TargetNotEligible: "That account cannot be used to swap PTSI for bonds: what it owes is not above 80% of the value of its locked bonds.",
  ReserveSufficient: "The vault's own bonds cover this amount, so a plain swap is the way to do it.",
  ExitOnly: "The vault only lets value out for now: no new deposits, no new dollars, no payments or sales. Repaying and taking bonds out still work.",
  UnbookedLoss: "Bonds are missing from the vault and it is not settled who pays for them, so none can leave and no new dollars can be had. Repaying still works.",
  PtsiExists: "There is enough PTSI to pay this back, so locked bonds cannot be used for it.",
  DeskShort: "The desk has fewer bonds left than this amount buys.",
  BelowMinimum: "The value of the bond moved, and this amount now buys fewer bonds than were shown. Nothing was bought.",
  NotAvailable: "This app cannot make that call on testnet yet. Nothing was sent.",
  NoOffers: "Nobody is offering to trade this amount right now. Nothing was sent.",
  AlreadySending: "Another transaction from this account is still being sent. Wait for it to finish.",
  NetworkUnavailable: "Stellar testnet did not answer in time. Nothing was changed. Try again in a moment.",
  Unconfirmed: "The transaction was sent but testnet has not confirmed it yet. It may still go through.",
  TransactionRejected: "The network did not accept this. Nothing was changed.",
  PasskeyCancelled: "The passkey request was cancelled or timed out, or this device has no passkey for this site. Nothing was sent.",
  PasskeyUnsupported: "This browser or address cannot use passkeys. A test account in this browser still works.",
  PasskeyAccountMissing: "No Potosí account was found for that passkey, or it could not be checked.",
  SponsorUnavailable: "The service that pays the network fee is not answering. Nothing was sent.",
  SponsorRefused: "The service that pays the network fee refused this. Nothing was sent.",
  WalletMissing: "No Stellar wallet was found in this browser.",
  WalletDeclined: "The wallet did not approve this. Nothing was sent.",
  WalletWrongNetwork: "The wallet is on another network than this site.",
  SignInCancelled: "The sign-in was not finished. Nothing was done.",
  SignInUnavailable: "Pollar, the service people sign in with, is not answering. Nothing was sent. Entering without signing in still works.",
  SignInEnded: "The session ended. Sign in again to go on. Nothing was sent.",
  SignInRefused: "Pollar, the service people sign in with, did not allow this. Nothing was sent.",
  AccountNotReady: "The wallet that Pollar makes for this account is not ready. Nothing was sent. Try again in a moment.",
  FeeNotCovered: "Nobody paid the network fee, and this account has no XLM to pay it. Nothing was sent.",
  SignatureDeclined: "You did not confirm it. Nothing was sent.",
  PasskeyNotAccepted: "That passkey does not sign for this account. Nothing was sent.",
};

export class PotosiError extends Error {
  readonly name = "PotosiError";
  readonly code: ErrorCodeValue;
  readonly errorName: ErrorName;

  constructor(errorName: ErrorName, detail?: string) {
    super(detail ? `${ERROR_MESSAGES[errorName]} ${detail}` : ERROR_MESSAGES[errorName]);
    this.errorName = errorName;
    this.code = ErrorCode[errorName];
  }
}

export function isPotosiError(value: unknown): value is PotosiError {
  return value instanceof PotosiError;
}
