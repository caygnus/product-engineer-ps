import { serve } from "@hono/node-server";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { createApp } from "./app.js";
import { RunOrchestrator } from "./orchestrator.js";
import { EventStore } from "./store.js";

const port = Number(process.env.PORT ?? 8787);
const dbPath = resolve(process.env.DB_PATH ?? "./data/events.sqlite");

mkdirSync(dirname(dbPath), { recursive: true });

const store = new EventStore({ path: dbPath });
const orchestrator = new RunOrchestrator(store);
const recovery = orchestrator.recoverAfterRestart();

const app = createApp({ store, orchestrator });

console.log(
  JSON.stringify({
    msg: "server_start",
    port,
    dbPath,
    interruptedAbandonedRuns: recovery.interrupted,
  }),
);

serve({ fetch: app.fetch, port, hostname: "127.0.0.1" });
