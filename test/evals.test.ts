import { ChromaClient } from "chromadb";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { report, score, type Score } from "../evals/retrieval.js";
import { HashingEmbedder } from "../src/embeddings.js";
import { DocumentStore } from "../src/store.js";

// The offline embedder on the sample help pages. A change to chunking, stemming or the distance
// cut-off that makes the search worse fails here.
const chroma = new ChromaClient({ host: process.env.CHROMA_HOST ?? "localhost", port: Number(process.env.CHROMA_PORT ?? 8000) });
const collection = `evals_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
let s: Score;

beforeAll(async () => {
  const store = await DocumentStore.open(chroma, collection, new HashingEmbedder());
  const docs = JSON.parse(readFileSync(new URL("../demo/docs.json", import.meta.url), "utf8")) as { title: string; text: string }[];
  for (const d of docs) await store.addDocument(d.title, d.text);
  s = await score((q) => store.search(q, 5), 0.88);
  console.log(report(s));
}, 60_000);
afterAll(() => chroma.deleteCollection({ name: collection }));

it("finds the right page first for most questions that share its words", () => {
  expect(s.first / s.answerable).toBeGreaterThanOrEqual(0.5);
});

it("finds no source for questions the pages don't answer", () => {
  expect(s.noSource).toBe(s.unanswerable);
});
