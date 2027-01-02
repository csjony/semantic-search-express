import { ChromaClient } from "chromadb";
import OpenAI from "openai";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { GatewayEmbedder, HashingEmbedder } from "./embeddings.js";
import { GatewayChat } from "./rag.js";
import { DocumentStore } from "./store.js";

const config = loadConfig();
const gateway = config.LLM_BASE_URL
  ? new OpenAI({ baseURL: config.LLM_BASE_URL, apiKey: config.LLM_API_KEY ?? "unused", timeout: 60_000 })
  : null;

const embedder =
  config.EMBEDDINGS === "local" ? new HashingEmbedder() : new GatewayEmbedder(gateway!, config.EMBEDDING_MODEL!);
const chroma = new ChromaClient({ host: config.CHROMA_HOST, port: config.CHROMA_PORT, ssl: config.CHROMA_SSL });
const store = await DocumentStore.open(chroma, config.CHROMA_COLLECTION, embedder);
const chat = gateway && config.LLM_MODEL ? new GatewayChat(gateway, config.LLM_MODEL) : null;

const maxDistance = config.MAX_DISTANCE ?? (config.EMBEDDINGS === "local" ? 0.88 : 0.8);

const server = createApp({
  store,
  chat,
  maxDistance,
  embeddings: config.EMBEDDINGS,
  writeToken: config.WRITE_TOKEN,
  trustedProxies: config.TRUSTED_PROXIES,
}).listen(config.PORT, () => {
  if (!config.WRITE_TOKEN) console.warn(JSON.stringify({ event: "library_open", note: "WRITE_TOKEN is not set: anyone can add and remove documents" }));
  console.log(JSON.stringify({ event: "listening", port: config.PORT, embeddings: config.EMBEDDINGS, answers: !!chat }));
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
