/**
 * The public RPC refuses a call while its queue is full, with "preflight queue
 * full; retry later" or an HTTP 429. Nothing was sent then, so the same command
 * can be run again.
 */
const BUSY = /preflight queue full|retry later|too many requests|\b(status|code|error)\W{0,3}(429|503)\b/i;
/** The CLI prints this when it has a transaction to send: after it, running the command again could send two. */
const SIGNED = /Signing transaction: [0-9a-f]{64}/;

/** Pauses before the second, third, fourth and fifth attempt. */
export const PAUSES_MS: readonly number[] = [2_000, 5_000, 10_000, 20_000];

export interface CliResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

export const wasBusy = ({ ok, stderr }: CliResult) => !ok && BUSY.test(stderr) && !SIGNED.test(stderr);

export function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Runs a command until the network takes it, five times at most. The last answer is returned as it came. */
export function untilTaken(run: () => CliResult, pause: (ms: number) => void = sleep): CliResult {
  let result = run();
  for (const ms of PAUSES_MS) {
    if (!wasBusy(result)) break;
    console.error(`testnet is busy, asking again in ${ms / 1000} s`);
    pause(ms);
    result = run();
  }
  return result;
}
