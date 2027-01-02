import { createHash } from "node:crypto";
import OpenAI from "openai";

export interface Embedder {
  /** Names the vectors it makes. Vectors from two embedders can't be compared. */
  readonly id: string;
  embed(texts: string[]): Promise<number[][]>;
}

/** Embeddings from an OpenAI-compatible gateway: a LiteLLM proxy or OpenRouter. */
export class GatewayEmbedder implements Embedder {
  constructor(
    private readonly client: OpenAI,
    private readonly model: string,
  ) {
    this.id = `gateway:${model}`;
  }

  readonly id: string;

  async embed(texts: string[]): Promise<number[][]> {
    const out: number[][] = [];
    // Batches keep each request well under gateway size limits.
    for (let i = 0; i < texts.length; i += 64) {
      const res = await this.client.embeddings.create({ model: this.model, input: texts.slice(i, i + 64) });
      if (res.data.length !== Math.min(64, texts.length - i)) throw new Error("The gateway returned too few embeddings");
      out.push(...res.data.sort((a, b) => a.index - b.index).map((d) => d.embedding));
    }
    return out;
  }
}

// Words too common to say anything about a passage.
const STOP_WORDS = new Set(
  ("a about after all also am an and any are as at be been before but by can could did do does doing " +
    "for from had has have how i if in into is it its just me my no not of on or our out over so some " +
    "than that the their them then there these they this to too up us was we were what when where which " +
    "while who why will with would you your " +
    // What is left of "don't" and "isn't" once the apostrophe and the rest are dropped.
    "ain aren couldn didn doesn don hadn hasn haven isn shouldn wasn weren won wouldn").split(" "),
);

/** A light stemmer, so "refunds", "refunded" and "refunding" count as one word. */
export function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

/** The terms a text is embedded from: its stemmed content words and each adjacent pair. */
export function terms(text: string): string[] {
  // Without this, "what's" and "women's" would share the word "s".
  const whole = text.toLowerCase().replace(/['\u2019](?:s|t|d|m|re|ve|ll)(?!\p{L})/gu, "");
  const words = (whole.match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !STOP_WORDS.has(w)).map(stem);
  return [...words, ...words.slice(1).map((w, i) => `${words[i]} ${w}`)];
}

/**
 * A small offline embedder: hashed counts of stemmed words and word pairs, normalised.
 * It matches words, not meaning, but it's deterministic and free, which suits tests and
 * demos. The demo page runs the same algorithm in the browser.
 */
export class HashingEmbedder implements Embedder {
  readonly id: string;

  constructor(private readonly dims = 2048) {
    this.id = `local-hash-v2:${dims}`;
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((t) => this.vector(t));
  }

  private vector(text: string): number[] {
    const v = new Array<number>(this.dims).fill(0);
    for (const term of terms(text)) {
      const h = createHash("sha256").update(term).digest();
      const slot = h.readUInt32BE(0) % this.dims;
      // Pairs count half as much as single words.
      const weight = term.includes(" ") ? 0.5 : 1;
      v[slot]! += (h[4]! & 1 ? 1 : -1) * weight;
    }
    const norm = Math.hypot(...v) || 1;
    return v.map((x) => x / norm);
  }
}
