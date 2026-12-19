import { describe, expect, it } from "vitest";
import { chunkText } from "../src/chunk.js";

describe("chunkText", () => {
  it("keeps short text in one chunk", () => {
    expect(chunkText("  Hello   world.  ")).toEqual([{ index: 0, text: "Hello world." }]);
  });

  it("returns nothing for empty text", () => {
    expect(chunkText(" \n\n ")).toEqual([]);
  });

  it("splits long text near the size, with overlap and no lost words", () => {
    const sentences = Array.from({ length: 60 }, (_, i) => `Sentence number ${i} talks about topic ${i}.`);
    const chunks = chunkText(sentences.join(" "), 300, 60);
    expect(chunks.length).toBeGreaterThan(5);
    for (const c of chunks) expect(c.text.length).toBeLessThanOrEqual(300 + 60);
    for (const s of sentences) expect(chunks.some((c) => c.text.includes(s))).toBe(true);
    // Consecutive chunks share a little text.
    const tail = chunks[0]!.text.slice(-20).trim();
    expect(chunks[1]!.text).toContain(tail.split(" ").at(-1)!);
  });

  it("hard-splits a single word longer than the size", () => {
    expect(chunkText("x".repeat(1000), 400).length).toBe(3);
  });
});
