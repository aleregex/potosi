/** Why the sponsor did not send something, with the HTTP status that says so. */
export class Refusal extends Error {
  readonly status: number;
  /** The simulation's own words, when a contract said no. */
  readonly contractError: string | undefined;

  constructor(status: number, message: string, contractError?: string) {
    super(message);
    this.status = status;
    this.contractError = contractError;
  }
}
