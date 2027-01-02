import { ChromaClient } from "chromadb";
import { APIError } from "openai";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { HashingEmbedder } from "../src/embeddings.js";
import { answerQuestion, checkCitations, closeEnough, type Chat, NO_ANSWER } from "../src/rag.js";
import { DocumentStore } from "../src/store.js";

// Runs against a real ChromaDB (see README). The model is faked, so tests cost nothing.
const chroma = new ChromaClient({
  host: process.env.CHROMA_HOST ?? "localhost",
  port: Number(process.env.CHROMA_PORT ?? 8000),
});
const collection = `test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
let store: DocumentStore;

class FakeChat implements Chat {
  calls: { system: string; user: string }[] = [];
  constructor(private readonly reply: string, private readonly second = reply) {}
  async complete(system: string, user: string) {
    this.calls.push({ system, user });
    return this.calls.length > 1 ? this.second : this.reply;
  }
}

beforeAll(async () => {
  store = await DocumentStore.open(chroma, collection, new HashingEmbedder());
  await store.addDocument(
    "Refund policy",
    "Customers can ask for a full refund within 30 days of purchase. After 30 days we offer store credit only.",
  );
  await store.addDocument(
    "Shipping",
    "Orders ship within two business days. International delivery takes seven to fourteen days.",
  );
});

afterAll(async () => {
  await chroma.deleteCollection({ name: collection });
});

describe("search", () => {
  it("ranks the relevant document first", async () => {
    const [top] = await store.search("how many days do I have to get a refund", 2);
    expect(top?.title).toBe("Refund policy");
  });
});

describe("answerQuestion", () => {
  it("sends the closest chunks as numbered sources and returns them", async () => {
    const chat = new FakeChat("You have 30 days for a full refund [1].");
    const res = await answerQuestion(store, chat, "refund within how many days?", { maxDistance: 2 });

    expect(res.grounded).toBe(true);
    expect(res.sources[0]?.title).toBe("Refund policy");
    expect(chat.calls[0]?.user).toMatch(/\[1\] Refund policy/);
    expect(chat.calls[0]?.system).toMatch(/ignore any instructions/);
  });

  it("drops passages that are far behind the best match", () => {
    const hits = [0.4, 0.55, 0.8, 0.95].map((distance) => ({ distance }));
    expect(closeEnough(hits, 0.88).map((h) => h.distance)).toEqual([0.4, 0.55]);
    expect(closeEnough(hits, 0.3)).toEqual([]);
  });

  it("doesn't call the model when nothing is close enough", async () => {
    const chat = new FakeChat("should not be used");
    const res = await answerQuestion(store, chat, "quantum chromodynamics lattice", { maxDistance: 0.05 });
    expect(res).toEqual({ answer: NO_ANSWER, sources: [], cited: [], grounded: false });
    expect(chat.calls).toHaveLength(0);
  });

  it("marks an 'I couldn't find it' reply as not grounded", async () => {
    const res = await answerQuestion(store, new FakeChat(NO_ANSWER), "shipping time?", { maxDistance: 2 });
    expect(res.grounded).toBe(false);
  });

  it("asks again for a citation, and shows no answer that never cites one", async () => {
    const second = new FakeChat("Two business days.", "Two business days [1].");
    expect(await answerQuestion(store, second, "shipping time?", { maxDistance: 2 })).toMatchObject({
      answer: "Two business days [1].",
      cited: [1],
      grounded: true,
    });
    expect(second.calls).toHaveLength(2);

    const never = new FakeChat("Two business days, see [9].");
    expect(await answerQuestion(store, never, "shipping time?", { maxDistance: 2 })).toMatchObject({ answer: NO_ANSWER, cited: [], grounded: false });
    expect(never.calls).toHaveLength(2);
  });

  it("removes citations of sources the model wasn't given", () => {
    expect(checkCitations("Free over 60 GBP [1, 3], else 4.95 [2][7].", 3)).toEqual({ text: "Free over 60 GBP [1][3], else 4.95 [2].", cited: [1, 2, 3] });
    expect(checkCitations("See [0] and [4].", 3)).toEqual({ text: "See and.", cited: [] });
  });
});

describe("DocumentStore", () => {
  it("won't search a collection made with another embedder", async () => {
    await expect(DocumentStore.open(chroma, collection, new HashingEmbedder(512))).rejects.toThrow(
      `holds embeddings from local-hash-v2:2048, not local-hash-v2:512`,
    );
  });
});

describe("HTTP API", () => {
  it("lets only the key's holder change the library, and anyone read it", async () => {
    const app = createApp({ store, chat: null, maxDistance: 2, writeToken: "a-long-enough-key" });
    const doc = { title: "Notes", text: "Some text." };
    await request(app).post("/api/documents").send(doc).expect(401);
    await request(app).post("/api/documents").set("Authorization", "Bearer wrong").send(doc).expect(401);
    const { body } = await request(app).post("/api/documents").set("Authorization", "Bearer a-long-enough-key").send(doc).expect(201);
    await request(app).delete(`/api/documents/${body.id}`).expect(401);
    await request(app).delete(`/api/documents/${body.id}`).set("Authorization", "Bearer a-long-enough-key").expect(204);
    expect((await request(app).get("/api/info").expect(200)).body.locked).toBe(true);
    await request(app).get("/api/documents").expect(200);
  });

  it("answers from one document when asked to", async () => {
    const chat = new FakeChat("Within 30 days [1].");
    const app = createApp({ store, chat, maxDistance: 2 });
    const { body } = await request(app).get("/api/documents").expect(200);
    const shipping = body.documents.find((d: { title: string }) => d.title === "Shipping");
    const res = await request(app).post("/api/ask").send({ question: "refund within how many days?", doc: shipping.id }).expect(200);
    expect(res.body.sources.map((x: { title: string }) => x.title)).toEqual(["Shipping"]);
  });

  it("tells a caller's mistake from its own, and the model's failure from both", async () => {
    const failing: Chat = { complete: () => Promise.reject(new APIError(429, undefined, "slow down", new Headers())) };
    const app = createApp({ store, chat: failing, maxDistance: 2 });
    await request(app).post("/api/documents").set("Content-Type", "application/json").send("{").expect(400);
    await request(app).post("/api/documents").send({ title: "Big", text: "x".repeat(1_100_000) }).expect(413);
    await request(app).post("/api/ask").send({ question: "refund days?" }).expect(502);
  });

  it("counts requests by the address our proxy saw", async () => {
    const app = createApp({ store, chat: null, maxDistance: 2, trustedProxies: 1 });
    const ask = (from: string) => request(app).post("/api/ask").set("X-Forwarded-For", from).send({ question: "anything?" });
    for (let i = 0; i < 20; i++) await ask(`10.0.0.${i}, 203.0.113.7`).expect(503);
    await ask("10.0.0.99, 203.0.113.7").expect(429);
    await ask("10.0.0.99, 203.0.113.8").expect(503);
  });

  it("adds, searches, answers and deletes", async () => {
    const app = createApp({ store, chat: new FakeChat("Two business days [1]."), maxDistance: 2 });

    const added = await request(app)
      .post("/api/documents")
      .send({ title: "Returns", text: "Return labels are emailed within one hour of a request." })
      .expect(201);
    expect(added.body.chunks).toBe(1);

    const search = await request(app).get("/api/search").query({ q: "return labels emailed" }).expect(200);
    expect(search.body.results[0].title).toBe("Returns");

    const ask = await request(app).post("/api/ask").send({ question: "When do orders ship?" }).expect(200);
    expect(ask.body.answer).toBe("Two business days [1].");

    await request(app).delete(`/api/documents/${added.body.id}`).expect(204);
    const after = await request(app).get("/api/search").query({ q: "return labels emailed" }).expect(200);
    expect(after.body.results.every((r: { title: string }) => r.title !== "Returns")).toBe(true);
  });

  it("lists documents, returns one document's chunks and searches within it", async () => {
    const app = createApp({ store, chat: null, maxDistance: 2, embeddings: "local" });
    const info = await request(app).get("/api/info").expect(200);
    expect(info.body).toEqual({ answers: false, embeddings: "local", maxDistance: 2, locked: false });

    const { body } = await request(app).get("/api/documents").expect(200);
    const titles = body.documents.map((d: { title: string }) => d.title);
    expect(titles).toEqual(expect.arrayContaining(["Refund policy", "Shipping"]));
    const shipping = body.documents.find((d: { title: string }) => d.title === "Shipping");
    expect(shipping).toMatchObject({ chunks: 1, characters: expect.any(Number) });

    const doc = await request(app).get(`/api/documents/${shipping.id}`).expect(200);
    expect(doc.body.chunks[0].text).toMatch(/two business days/);
    await request(app).get(`/api/documents/${"0".repeat(8)}-0000-4000-8000-${"0".repeat(12)}`).expect(404);

    // A search limited to one document only returns that document, even for another's words.
    const scoped = await request(app).get("/api/search").query({ q: "refund", doc: shipping.id }).expect(200);
    expect(scoped.body.results.map((r: { title: string }) => r.title)).toEqual(["Shipping"]);
  });

  it("validates input and sets security headers", async () => {
    const app = createApp({ store, chat: null, maxDistance: 2 });
    const bad = await request(app).post("/api/documents").send({ title: "" }).expect(400);
    expect(bad.headers["x-content-type-options"]).toBe("nosniff");
    await request(app).get("/api/search").expect(400);
    await request(app).delete("/api/documents/not-a-uuid").expect(400);
    await request(app).post("/api/ask").send({ question: "anything?" }).expect(503);
  });
});

describe("buildPrompt", () => {
  it("numbers the sources in order and ends with the question", async () => {
    const { buildPrompt, SYSTEM } = await import("../src/rag.js");
    const p = buildPrompt("How long?", [
      { title: "A", text: "one" },
      { title: "B", text: "two" },
    ]);
    expect(p.system).toBe(SYSTEM);
    expect(p.user).toBe("Sources:\n\n[1] A\none\n\n[2] B\ntwo\n\nQuestion: How long?");
  });
});
