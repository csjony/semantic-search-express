import { randomUUID } from "node:crypto";
import { ChromaClient, type Collection } from "chromadb";
import { chunkText } from "./chunk.js";
import type { Embedder } from "./embeddings.js";

export interface Hit {
  docId: string;
  title: string;
  chunk: number;
  text: string;
  distance: number;
}

type ChunkMeta = { doc_id: string; title: string; chunk: number };

/** Documents in ChromaDB, one record per chunk, with cosine distance. */
export class DocumentStore {
  private constructor(
    private readonly collection: Collection,
    private readonly embedder: Embedder,
  ) {}

  static async open(client: ChromaClient, name: string, embedder: Embedder): Promise<DocumentStore> {
    const collection = await client.getOrCreateCollection({
      name,
      configuration: { hnsw: { space: "cosine" } },
      // Embeddings are always passed in, so Chroma never embeds on its own.
      embeddingFunction: null,
    });
    return new DocumentStore(collection, embedder);
  }

  async addDocument(title: string, text: string): Promise<{ id: string; chunks: number }> {
    const chunks = chunkText(text);
    if (chunks.length === 0) throw new Error("The document has no text.");
    const id = randomUUID();
    const embeddings = await this.embedder.embed(chunks.map((c) => `${title}\n${c.text}`));
    await this.collection.add({
      ids: chunks.map((c) => `${id}:${c.index}`),
      embeddings,
      documents: chunks.map((c) => c.text),
      metadatas: chunks.map((c) => ({ doc_id: id, title, chunk: c.index }) satisfies ChunkMeta),
    });
    return { id, chunks: chunks.length };
  }

  async deleteDocument(id: string): Promise<void> {
    await this.collection.delete({ where: { doc_id: id } });
  }

  async search(query: string, limit = 5): Promise<Hit[]> {
    const [embedding] = await this.embedder.embed([query]);
    const res = await this.collection.query<ChunkMeta>({
      queryEmbeddings: [embedding!],
      nResults: limit,
      include: ["documents", "metadatas", "distances"],
    });
    const hits: Hit[] = [];
    const ids = res.ids[0] ?? [];
    for (let i = 0; i < ids.length; i++) {
      const meta = res.metadatas[0]?.[i];
      const text = res.documents[0]?.[i];
      const distance = res.distances[0]?.[i];
      if (!meta || text == null || distance == null) continue;
      hits.push({ docId: meta.doc_id, title: meta.title, chunk: meta.chunk, text, distance });
    }
    return hits;
  }

  async count(): Promise<number> {
    return this.collection.count();
  }
}
