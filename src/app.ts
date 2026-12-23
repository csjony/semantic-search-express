import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { answerQuestion, type Chat } from "./rag.js";
import type { DocumentStore } from "./store.js";

const documentBody = z.object({
  title: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1).max(200_000),
});
const askBody = z.object({ question: z.string().trim().min(3).max(1_000) });
const searchQuery = z.object({
  q: z.string().trim().min(1).max(500),
  limit: z.coerce.number().int().min(1).max(20).default(5),
  doc: z.uuid().optional(),
});

/** A small fixed-window rate limit per IP; a shared store (Redis) would replace it at scale. */
function rateLimit(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; reset: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip ?? "unknown";
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.reset < now) {
      hits.set(key, { count: 1, reset: now + windowMs });
      return next();
    }
    if (++entry.count > limit) {
      res.setHeader("Retry-After", Math.ceil((entry.reset - now) / 1000));
      return res.status(429).json({ error: "Too many requests. Please wait a moment." });
    }
    next();
  };
}

export function createApp(deps: {
  store: DocumentStore;
  chat: Chat | null;
  maxDistance: number;
  embeddings?: "gateway" | "local";
}) {
  const app = express();
  app.disable("x-powered-by");
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self'; script-src 'self'");
    next();
  });
  app.use(express.json({ limit: "1mb" }));
  app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));

  app.get("/healthz", async (_req, res) => {
    res.json({ status: "ok", chunks: await deps.store.count() });
  });

  // What the page needs to know to explain itself: whether answers are on, and how search works.
  app.get("/api/info", (_req, res) => {
    res.json({ answers: !!deps.chat, embeddings: deps.embeddings ?? "gateway", maxDistance: deps.maxDistance });
  });

  app.get("/api/documents", async (_req, res) => {
    res.json({ documents: await deps.store.listDocuments() });
  });

  app.get("/api/documents/:id", async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    const doc = await deps.store.chunksOf(id);
    if (!doc) return res.status(404).json({ error: "No document with that id." });
    res.json({ id, ...doc });
  });

  app.post("/api/documents", rateLimit(30, 60_000), async (req, res) => {
    const body = documentBody.parse(req.body);
    res.status(201).json(await deps.store.addDocument(body.title, body.text));
  });

  app.delete("/api/documents/:id", async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    await deps.store.deleteDocument(id);
    res.status(204).end();
  });

  app.get("/api/search", rateLimit(60, 60_000), async (req, res) => {
    const { q, limit, doc } = searchQuery.parse(req.query);
    res.json({ results: await deps.store.search(q, limit, doc) });
  });

  app.post("/api/ask", rateLimit(20, 60_000), async (req, res) => {
    if (!deps.chat) return res.status(503).json({ error: "Answering is off: set LLM_BASE_URL and LLM_MODEL." });
    const { question } = askBody.parse(req.body);
    res.json(await answerQuestion(deps.store, deps.chat, question, { maxDistance: deps.maxDistance }));
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: "Invalid request", issues: err.issues.map((i) => i.message) });
    }
    if (err instanceof SyntaxError) return res.status(400).json({ error: "The body must be JSON." });
    console.error(JSON.stringify({ event: "request_failed", error: err instanceof Error ? err.message : String(err) }));
    res.status(500).json({ error: "Something went wrong." });
  });

  return app;
}
