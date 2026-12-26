// A stand-in for standards' webhook, which starts the signing: it counts.
import { WorkerEntrypoint } from "cloudflare:workers";

let started = 0;

export class Signing extends WorkerEntrypoint {
  start() {
    started++;
  }
}

export default { fetch: () => new Response(String(started)) };
