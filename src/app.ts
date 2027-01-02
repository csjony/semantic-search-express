import { createHash, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import express, { type NextFunction, type Request, type Response } from "express";
import { APIError } from "openai";
import { z } from "zod";
import { answerQuestion, type Chat } from "./rag.js";
import type { DocumentStore } from "./store.js";

const documentBody = z.object({
  // On one line, because the prompt puts each source's title on a line of its own.
  title: z.string().trim().min(1).max(200).transform((t) => t.replace(/\s+/g, " ")),
  text: z.string().trim().min(1).max(200_000),
});
const askBody = z.object({ question: z.string().trim().min(3).max(1_000), doc: z.uuid().optional() });
const searchQuery = z.object({
  q: z.string().trim().min(1).max(500),
  limit: z.coerce.number().int().min(1).max(20).default(5),
  doc: z.uuid().optional(),
});

/** A small fixed-window rate limit per IP; a shared store (Redis) would replace it at scale. */
function rateLimit(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; reset: number }>();
  let sweepAt = 0;
  return (req: Request, res: Response, next: NextFunction) => {
    const key = req.ip ?? "unknown";
    const now = Date.now();
    if (now >= sweepAt) {
      // Forget clients whose window is over, or the map would keep every address ever seen.
      for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
      sweepAt = now + windowMs;
    }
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

/** Lets a request through only with the token, compared in constant time. */
function needsToken(token: string | undefined) {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return (req: Request, res: Response, next: NextFunction) => {
    if (!token) return next();
    const given = /^Bearer (.+)$/i.exec(req.headers.authorization ?? "")?.[1] ?? "";
    if (timingSafeEqual(digest(given), digest(token))) return next();
    res.setHeader("WWW-Authenticate", "Bearer");
    res.status(401).json({ error: "Changing the library needs its key." });
  };
}

export function createApp(deps: {
  store: DocumentStore;
  chat: Chat | null;
  maxDistance: number;
  embeddings?: "gateway" | "local";
  writeToken?: string;
  trustedProxies?: number;
}) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", deps.trustedProxies ?? 0);
  const canWrite = needsToken(deps.writeToken);
  const writes = rateLimit(30, 60_000);
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Content-Security-Policy", "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    next();
  });
  app.use(express.static(fileURLToPath(new URL("../public", import.meta.url))));

  app.get("/healthz", async (_req, res) => {
    try {
      res.json({ status: "ok", chunks: await deps.store.count() });
    } catch {
      res.status(503).json({ status: "no database" });
    }
  });

  // What the page needs to know to explain itself: whether answers are on, and how search works.
  app.get("/api/info", (_req, res) => {
    res.json({
      answers: !!deps.chat,
      embeddings: deps.embeddings ?? "gateway",
      maxDistance: deps.maxDistance,
      locked: !!deps.writeToken,
    });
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

  app.post("/api/documents", writes, canWrite, express.json({ limit: "1mb" }), async (req, res) => {
    const body = documentBody.parse(req.body);
    res.status(201).json(await deps.store.addDocument(body.title, body.text));
  });

  app.delete("/api/documents/:id", writes, canWrite, async (req, res) => {
    const id = z.uuid().parse(req.params.id);
    await deps.store.deleteDocument(id);
    res.status(204).end();
  });

  app.get("/api/search", rateLimit(60, 60_000), async (req, res) => {
    const { q, limit, doc } = searchQuery.parse(req.query);
    res.json({ results: await deps.store.search(q, limit, doc) });
  });

  app.post("/api/ask", rateLimit(20, 60_000), express.json({ limit: "16kb" }), async (req, res) => {
    if (!deps.chat) return res.status(503).json({ error: "Answering is off: set LLM_BASE_URL and LLM_MODEL." });
    const { question, doc } = askBody.parse(req.body);
    res.json(await answerQuestion(deps.store, deps.chat, question, { maxDistance: deps.maxDistance, docId: doc }));
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: "Invalid request", issues: err.issues.map((i) => i.message) });
    }
    // What the body parser refuses: bad JSON, an unknown encoding, a body that is too big.
    const status = (err as { status?: unknown } | null)?.status;
    if (!(err instanceof APIError) && typeof status === "number" && status >= 400 && status < 500) {
      return res.status(status).json({ error: status === 413 ? "That is too much text at once." : "The body must be JSON." });
    }
    console.error(JSON.stringify({ event: "request_failed", error: err instanceof Error ? err.message : String(err) }));
    if (err instanceof APIError) return res.status(502).json({ error: "The model didn't answer. Please try again." });
    res.status(500).json({ error: "Something went wrong." });
  });

  return app;
}
