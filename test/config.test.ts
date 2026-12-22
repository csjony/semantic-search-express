import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("treats empty variables, as Docker Compose passes them, as not set", () => {
    const config = loadConfig({ EMBEDDINGS: "local", LLM_BASE_URL: "", LLM_MODEL: "", EMBEDDING_MODEL: "" });
    expect(config.EMBEDDINGS).toBe("local");
    expect(config.LLM_BASE_URL).toBeUndefined();
  });

  it("still rejects a malformed gateway URL", () => {
    expect(() => loadConfig({ EMBEDDINGS: "local", LLM_BASE_URL: "not a url" })).toThrow();
  });
});
