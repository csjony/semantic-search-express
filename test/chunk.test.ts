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

  it("starts every chunk at the start of a sentence, and repeats only whole sentences", () => {
    const text = Array.from({ length: 12 }, (_, i) => `Rule ${i} costs 4.95 GBP and applies to every order.`).join(" ");
    const chunks = chunkText(text, 200, 60);
    for (const c of chunks) expect(c.text).toMatch(/^Rule \d+ costs/);
    expect(chunks[1]!.text.startsWith(chunks[0]!.text.match(/Rule \d+ costs [^R]+$/)![0])).toBe(true);
  });

  it("keeps separate paragraphs apart, with no repeated text when overlap is 0", () => {
    const chunks = chunkText(`${"First part. ".repeat(20)}\n\n${"Second part. ".repeat(20)}`, 250, 0);
    expect(chunks.map((c) => c.text.slice(0, 6))).toEqual(["First ", "Second", "Second"].slice(0, chunks.length));
    expect(chunks.map((c) => c.text).join(" ").match(/First part\./g)).toHaveLength(20);
  });

  it("doesn't break prices, file names and addresses", () => {
    const sentence = 'It costs 4.95 GBP; see .env, v1.2.3 and example.com/a?b=1 and index.ts first.';
    const chunks = chunkText(Array(12).fill(sentence).join(" "));
    expect(chunks.length).toBeGreaterThan(2);
    for (const c of chunks) expect(c.text.replaceAll(sentence, "").trim()).toBe("");
  });

  it("splits Japanese at its own full stops, and never inside an emoji", () => {
    for (const c of chunkText("日本語の文です。".repeat(100))) expect(c.text).toMatch(/^日.*。$/);
    for (const c of chunkText("🏕".repeat(500), 101)) expect(c.text).toMatch(/^(🏕)+$/u);
  });

  it("hard-splits a single word longer than the size", () => {
    expect(chunkText("x".repeat(1000), 400).length).toBe(3);
  });
});
