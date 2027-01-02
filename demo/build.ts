// Builds the demo page from a running copy of the app (ChromaDB, offline embeddings):
// adds the sample documents through the API, reads back how they were stored, and runs a
// fixed set of searches. The page then repeats every search in the browser with the same
// embedder and checks that it ranks the same passages ChromaDB did.
//   npx tsx demo/build.ts <app url> <out dir> [url of a second copy that uses a model's embeddings]
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chunkText } from "../src/chunk.js";
import { report, scoreApp } from "../evals/retrieval.js";
import { buildPrompt, closeEnough, MARGIN, NO_ANSWER, SYSTEM } from "../src/rag.js";

const [base = "http://localhost:3000", out = "site", meaningUrl] = process.argv.slice(2);
const here = new URL(".", import.meta.url).pathname;
mkdirSync(out, { recursive: true });

async function api<T>(path: string, init?: RequestInit, at = base): Promise<T> {
  const res = await fetch(new URL(path, at), { headers: { "content-type": "application/json" }, ...init });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

type Hit = { docId: string; title: string; chunk: number; text: string; distance: number };
const QUERIES = [
  "How long do refunds take?",
  "Can I return a gift card?",
  "Is delivery free?",
  "How do I wash a down jacket?",
  "I forgot my password",
  "Can someone else collect my order?",
  "Which size should I pick for a base layer?",
  "Do you sell my data?",
  "How much does a zip repair cost?",
  "What is the capital of Peru?",
];

async function main() {
  const docs = JSON.parse(readFileSync(join(here, "docs.json"), "utf8")) as { title: string; text: string }[];
  for (const at of meaningUrl ? [base, meaningUrl] : [base]) {
    const before = await api<{ documents: { title: string }[] }>("/api/documents", undefined, at);
    for (const doc of docs) {
      if (before.documents.some((d) => d.title === doc.title)) continue;
      await api("/api/documents", { method: "POST", body: JSON.stringify(doc) }, at);
    }
  }

  const info = await api<{ answers: boolean; embeddings: string; maxDistance: number }>("/api/info");
  if (info.embeddings !== "local") throw new Error("The demo needs EMBEDDINGS=local.");
  const { documents } = await api<{ documents: { id: string; title: string }[] }>("/api/documents");

  const stored = [];
  for (const d of documents) {
    const doc = await api<{ title: string; chunks: { index: number; text: string }[] }>(`/api/documents/${d.id}`);
    const source = docs.find((x) => x.title === doc.title)!;
    // The chunks ChromaDB holds must be exactly what the app's chunker makes of the text.
    const expected = chunkText(source.text).map((c) => c.text);
    if (JSON.stringify(expected) !== JSON.stringify(doc.chunks.map((c) => c.text))) throw new Error(`chunks differ: ${doc.title}`);
    stored.push({ id: d.id, title: doc.title, text: source.text, chunks: doc.chunks.map((c) => c.text) });
  }
  stored.sort((a, b) => docs.findIndex((x) => x.title === a.title) - docs.findIndex((x) => x.title === b.title));

  const searches = [];
  for (const q of QUERIES) {
    const { results } = await api<{ results: Hit[] }>(`/api/search?${new URLSearchParams({ q, limit: "5" })}`);
    const sources = closeEnough(results, info.maxDistance);
    // With a model behind the app (CI starts a small open one), the real /api/ask answer, recorded.
    let recorded: { answer: string; grounded: boolean; seconds: number } | null = null;
    if (info.answers) {
      const started = performance.now();
      const a = await api<{ answer: string; grounded: boolean }>("/api/ask", { method: "POST", body: JSON.stringify({ question: q }) });
      recorded = { answer: a.answer, grounded: a.grounded, seconds: Number(((performance.now() - started) / 1000).toFixed(1)) };
      console.log(`${recorded.seconds}s  ${q}`);
    }
    searches.push({
      q,
      chroma: results.map((h) => ({ docId: h.docId, chunk: h.chunk, distance: Number(h.distance.toFixed(6)) })),
      // What /api/ask would send for this question, built by the app's own code.
      prompt: sources.length ? buildPrompt(q, sources).user : null,
      recorded,
    });
  }

  const words = await scoreApp(base);
  console.log(`\nMatching words\n${report(words)}`);
  const meaning = meaningUrl ? { model: process.env.EMBEDDING_MODEL ?? "a model", ...(await scoreApp(meaningUrl)) } : null;
  if (meaning) console.log(`\nMatching meaning, ${meaning.model}\n${report(meaning)}`);
  // If a model that knows what words mean can't beat counting them, something is wired wrong.
  if (meaning && meaning.first <= words.first) throw new Error("Model embeddings did no better than word matching");

  const data = {
    scores: { words, meaning },
    built: new Date().toISOString(),
    maxDistance: info.maxDistance,
    margin: MARGIN,
    system: SYSTEM,
    model: info.answers ? (process.env.LLM_MODEL ?? null) : null,
    noAnswer: NO_ANSWER,
    documents: stored,
    searches,
  };
  writeFileSync(join(out, "data.json"), JSON.stringify(data));
  for (const f of ["index.html", "app.js", "demo.css"]) copyFileSync(join(here, f), join(out, f));
  cpSync(join(here, "fonts"), join(out, "fonts"), { recursive: true });
  console.log(`wrote ${out}: ${stored.length} documents, ${stored.reduce((n, d) => n + d.chunks.length, 0)} chunks, ${searches.length} searches`);
}

void main();
