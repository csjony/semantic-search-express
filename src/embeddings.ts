import { createHash } from "node:crypto";
import OpenAI from "openai";

export interface Embedder {
  embed(texts: string[]): Promise<number[][]>;
}

/** Embeddings from an OpenAI-compatible gateway: a LiteLLM proxy or OpenRouter. */
export class GatewayEmbedder implements Embedder {
  constructor(
    private readonly client: OpenAI,
    private readonly model: string,
  ) {}

  async embed(texts: string[]): Promise<number[][]> {
    const out: number[][] = [];
    // Batches keep each request well under gateway size limits.
    for (let i = 0; i < texts.length; i += 64) {
      const res = await this.client.embeddings.create({ model: this.model, input: texts.slice(i, i + 64) });
      out.push(...res.data.sort((a, b) => a.index - b.index).map((d) => d.embedding));
    }
    return out;
  }
}

/**
 * A small offline embedder: hashed word and word-pair counts, normalised. It knows nothing
 * about meaning, but it's deterministic and free, which suits tests and quick demos.
 */
export class HashingEmbedder implements Embedder {
  constructor(private readonly dims = 512) {}

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => this.vector(t));
  }

  private vector(text: string): number[] {
    const v = new Array<number>(this.dims).fill(0);
    const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
    const terms = [...words, ...words.slice(1).map((w, i) => `${words[i]} ${w}`)];
    for (const term of terms) {
      const h = createHash("sha256").update(term).digest();
      const slot = h.readUInt32BE(0) % this.dims;
      v[slot]! += h[4]! & 1 ? 1 : -1;
    }
    const norm = Math.hypot(...v) || 1;
    return v.map((x) => x / norm);
  }
}
