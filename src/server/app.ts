import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { cors } from "hono/cors";
import type { CreateMessageRequest, RunSnapshot } from "../shared/types.js";
import { HttpError, RunOrchestrator } from "./orchestrator.js";
import { EventStore } from "./store.js";

export type AppContext = {
  store: EventStore;
  orchestrator: RunOrchestrator;
};

export function createApp(ctx: AppContext): Hono {
  const app = new Hono();

  app.use("*", cors());

  app.get("/api/health", (c) => c.json({ ok: true }));

  app.post("/api/conversations", async (c) => {
    const conversation = ctx.store.createConversation();
    return c.json(conversation, 201);
  });

  app.post("/api/conversations/:conversationId/messages", async (c) => {
    try {
      const body = (await c.req.json()) as CreateMessageRequest;
      const result = ctx.orchestrator.startMessage(
        c.req.param("conversationId"),
        body,
      );
      return c.json(
        {
          conversationId: result.conversationId,
          userMessageId: result.userMessageId,
          runId: result.run.id,
          status: result.run.status,
        },
        201,
      );
    } catch (err) {
      return handleError(c, err);
    }
  });

  app.post("/api/messages", async (c) => {
    try {
      const body = (await c.req.json()) as CreateMessageRequest;
      const result = ctx.orchestrator.startMessage(undefined, body);
      return c.json(
        {
          conversationId: result.conversationId,
          userMessageId: result.userMessageId,
          runId: result.run.id,
          status: result.run.status,
        },
        201,
      );
    } catch (err) {
      return handleError(c, err);
    }
  });

  app.get("/api/runs/:runId", (c) => {
    const run = ctx.store.getRun(c.req.param("runId"));
    if (!run) return c.json({ error: "run not found" }, 404);
    const userMessage = ctx.store.getUserMessage(run.userMessageId);
    if (!userMessage) return c.json({ error: "user message not found" }, 500);
    const events = ctx.store.getAllEvents(run.id);
    const snapshot: RunSnapshot = {
      run,
      userMessage,
      events,
      nextSequence: ctx.store.latestSequence(run.id) + 1,
    };
    return c.json(snapshot);
  });

  /**
   * SSE stream. Query: cursor = last received sequence (0 = from start).
   * Events are named "stream"; cursor errors are named "cursor_error".
   */
  app.get("/api/runs/:runId/stream", (c) => {
    const runId = c.req.param("runId");
    const cursorRaw = c.req.query("cursor") ?? "0";
    const cursor = Number(cursorRaw);

    const run = ctx.store.getRun(runId);
    if (!run) return c.json({ error: "run not found" }, 404);

    return streamSSE(c, async (stream) => {
      try {
        for await (const item of ctx.orchestrator.streamFromCursor(
          runId,
          cursor,
        )) {
          if ("type" in item && item.type === "cursor_error") {
            await stream.writeSSE({
              event: "cursor_error",
              data: JSON.stringify(item.body),
            });
            return;
          }

          const event = item;
          await stream.writeSSE({
            id: String(event.sequence),
            event: "stream",
            data: JSON.stringify(event),
          });
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : "stream error";
        await stream.writeSSE({
          event: "error",
          data: JSON.stringify({ error: message }),
        });
      }
    });
  });

  return app;
}

function handleError(
  c: { json: (body: unknown, status?: number) => Response },
  err: unknown,
): Response {
  if (err instanceof HttpError) {
    return c.json({ error: err.message }, err.status);
  }
  console.error(err);
  return c.json({ error: "internal error" }, 500);
}
