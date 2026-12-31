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
  ])("may have been sent when %s", async (_case, reply) => {
    answers(reply);
    await expect(sponsor.submit("AAAA", ["AAAA"])).rejects.toMatchObject({ errorName: "Unconfirmed" });
  });

  it("was not sent when the sponsor says so", async () => {
    answers(async () => Response.json({ success: false, error: "Too many requests in a minute." }, { status: 429 }));
    await expect(sponsor.submit("AAAA", ["AAAA"])).rejects.toMatchObject({ errorName: "SponsorRefused" });
  });
});

it("a sponsor that is not there is still told before anything is asked of the passkey", async () => {
  answers(async () => new Response("not here", { status: 504 }));
  await expect(sponsor.check()).rejects.toMatchObject({ errorName: "SponsorUnavailable" });
});
