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

export interface DocumentInfo {
  id: string;
  title: string;
  chunks: number;
  characters: number;
  addedAt: string;
}

type ChunkMeta = { doc_id: string; title: string; chunk: number; characters: number; added_at: string };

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
      metadata: { embedder: embedder.id },
    });
    // An existing collection keeps the metadata it was made with. Searching it with another model's
    // vectors gives an error at best, and at worst confident nonsense.
    const made = collection.metadata?.embedder;
    if (made !== undefined && made !== embedder.id) {
      throw new Error(
        `The collection "${name}" holds embeddings from ${made}, not ${embedder.id}. ` +
          "Set CHROMA_COLLECTION to a new name and add the documents again.",
      );
    }
    return new DocumentStore(collection, embedder);
  }

  async addDocument(title: string, text: string): Promise<{ id: string; chunks: number }> {
    const chunks = chunkText(text);
    if (chunks.length === 0) throw new Error("The document has no text.");
    const id = randomUUID();
    const addedAt = new Date().toISOString();
    const embeddings = await this.embedder.embed(chunks.map((c) => `${title}\n${c.text}`));
    await this.collection.add({
      ids: chunks.map((c) => `${id}:${c.index}`),
      embeddings,
      documents: chunks.map((c) => c.text),
      metadatas: chunks.map((c) => ({ doc_id: id, title, chunk: c.index, characters: c.text.length, added_at: addedAt }) satisfies ChunkMeta),
    });
    return { id, chunks: chunks.length };
  }

  async deleteDocument(id: string): Promise<void> {
    await this.collection.delete({ where: { doc_id: id } });
  }

  /** Every document, newest first. Reads the metadata of every chunk, not its text, which suits a
   * library of thousands of chunks; a bigger one would keep documents in their own table. */
  async listDocuments(): Promise<DocumentInfo[]> {
    const res = await this.collection.get<ChunkMeta>({ include: ["metadatas"] });
    const docs = new Map<string, DocumentInfo>();
    res.metadatas.forEach((meta) => {
      if (!meta) return;
      const doc = docs.get(meta.doc_id) ?? {
        id: meta.doc_id,
        title: meta.title,
        chunks: 0,
        characters: 0,
        addedAt: meta.added_at,
      };
      doc.chunks++;
      doc.characters += meta.characters;
      docs.set(meta.doc_id, doc);
    });
    return [...docs.values()].sort((a, b) => b.addedAt.localeCompare(a.addedAt) || a.title.localeCompare(b.title));
  }

  /** One document's chunks in order, as they were stored. */
  async chunksOf(docId: string): Promise<{ title: string; chunks: { index: number; text: string }[] } | null> {
    const res = await this.collection.get<ChunkMeta>({ where: { doc_id: docId }, include: ["metadatas", "documents"] });
    if (res.ids.length === 0) return null;
    const chunks = res.metadatas
      .map((meta, i) => ({ index: meta?.chunk ?? i, text: res.documents[i] ?? "" }))
      .sort((a, b) => a.index - b.index);
    return { title: res.metadatas[0]?.title ?? "", chunks };
  }

  async search(query: string, limit = 5, docId?: string): Promise<Hit[]> {
    const [embedding] = await this.embedder.embed([query]);
    const res = await this.collection.query<ChunkMeta>({
      queryEmbeddings: [embedding!],
      nResults: limit,
      ...(docId ? { where: { doc_id: docId } } : {}),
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
