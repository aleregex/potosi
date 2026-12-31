// @vitest-environment node
/** Finding 4 of the outside review of 30 December 2026: what the browser makes of the sponsor's answers. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { SponsorClient } from "@/lib/potosi/soroban/passkey/sponsor";

afterEach(() => void vi.unstubAllGlobals());

const sponsor = new SponsorClient("https://sponsor.test");
const answers = (reply: () => Promise<Response>) => vi.stubGlobal("fetch", vi.fn(reply));

describe("a call that was handed to the sponsor", () => {
  it.each([
    ["the host stopped the request", async () => new Response("An error occurred with your deployment\n\nFUNCTION_INVOCATION_TIMEOUT", { status: 504 })],
    ["the answer is empty", async () => new Response(null, { status: 502 })],
    ["the answer was cut in the middle", async () => new Response('{"success":true,"ha', { status: 200 })],
    ["the connection dropped", async () => Promise.reject(new TypeError("Failed to fetch"))],
    ["the host answers 504 in a format of its own", async () => Response.json({ error: { code: "504", message: "An error occurred" } }, { status: 504 })],
    ["the host answers 502 in a format of its own", async () => Response.json({ error: { code: 502 } }, { status: 502 })],
    ["the host's error is a sentence", async () => Response.json({ error: "Gateway Timeout" }, { status: 504 })],
    ["it is said to be sent without its hash", async () => Response.json({ success: true })],
  ])("may have been sent when %s", async (_case, reply) => {
    answers(reply);
    await expect(sponsor.submit("AAAA", ["AAAA"])).rejects.toMatchObject({ errorName: "Unconfirmed" });
  });

  it.each([
    [422, "The sponsor does not pay for this function."],
    [429, "Too many requests in a minute. Wait a moment and try again."],
    [403, "This origin is not allowed to use the sponsor."],
    [502, "The sponsor could not reach testnet. Try again in a moment."],
  ])("was not sent when the sponsor itself says so with a %i", async (status, error) => {
    answers(async () => Response.json({ success: false, error }, { status }));
    await expect(sponsor.submit("AAAA", ["AAAA"])).rejects.toMatchObject({ errorName: "SponsorRefused", message: expect.stringContaining(error) as string });
  });

  it("carries the contract's refusal", async () => {
    answers(async () => Response.json({ success: false, error: "The network would refuse this call.", contractError: "HostError: Error(Contract, #4)" }, { status: 422 }));
    await expect(sponsor.submit("AAAA", ["AAAA"])).rejects.toMatchObject({ errorName: "AboveLimit" });
  });
});

it("a sponsor that is not there is still told before anything is asked of the passkey", async () => {
  answers(async () => new Response("not here", { status: 504 }));
  await expect(sponsor.check()).rejects.toMatchObject({ errorName: "SponsorUnavailable" });
});
