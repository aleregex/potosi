/** The sponsor's HTTP face. `POST /` takes `{ func, auth }`, `GET /health` says it is there. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Chain } from "./chain.ts";
import type { Config } from "./config.ts";
import { sponsorHandler } from "./handler.ts";
import { Meter } from "./limits.ts";

export interface SponsorOptions {
  config: Pick<Config, "origins" | "limits">;
  chain: Chain;
  meter?: Meter;
  log?: (line: string) => void;
}

export function sponsorServer({ config, chain, meter = new Meter(config.limits), log }: SponsorOptions): Server {
  const handle = sponsorHandler({ allows: (origin) => config.origins.includes(origin), chain, meter, log });

  async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const { status, body, headers } = await handle({
      method: request.method,
      path: request.url,
      origin: request.headers.origin,
      address: request.socket.remoteAddress,
      body: request,
    });
    response.writeHead(status, headers);
    response.end(body === null ? undefined : JSON.stringify(body));
  }

  const server = createServer((request, response) => void answer(request, response));
  server.requestTimeout = 30_000;
  return server;
}
