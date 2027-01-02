import { describe, expect, it } from "vitest";
import { HashingEmbedder, stem, terms } from "../src/embeddings.js";

describe("offline embedder", () => {
  it("stems plurals and verb endings to one word", () => {
    expect(["refunds", "refunded", "refunding", "deliveries", "glass"].map(stem)).toEqual([
      "refund",
      "refund",
      "refund",
      "delivery",
      "glass",
    ]);
  });

  it("drops common words and adds word pairs", () => {
    expect(terms("How long do refunds take?")).toEqual(["long", "refund", "take", "long refund", "refund take"]);
    expect(terms("What's in the women's boots I don't wear?")).toEqual(terms("women boots wear"));
  });

  it("gives unit vectors, and closer vectors for shared words", async () => {
    const [a, b, c] = await new HashingEmbedder().embed(["refund to your card", "card refunds", "tent care"]);
    const dot = (x: number[], y: number[]) => x.reduce((s, v, i) => s + v * y[i]!, 0);
    expect(dot(a!, a!)).toBeCloseTo(1, 6);
    expect(dot(a!, b!)).toBeGreaterThan(dot(a!, c!));
  });
});
