import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().int().default(3000),
  CHROMA_HOST: z.string().default("localhost"),
  CHROMA_PORT: z.coerce.number().int().default(8000),
  CHROMA_SSL: z.stringbool().default(false),
  CHROMA_COLLECTION: z.string().default("documents"),

  // Any OpenAI-compatible gateway: a LiteLLM proxy (e.g. http://localhost:4000/v1) or
  // OpenRouter (https://openrouter.ai/api/v1). Only the gateway holds provider keys.
  LLM_BASE_URL: z.url().optional(),
  LLM_API_KEY: z.string().optional(),
  LLM_MODEL: z.string().optional(),
  EMBEDDING_MODEL: z.string().optional(),
  // "local" uses a built-in hashing embedder: no API calls, good for tests and demos.
  EMBEDDINGS: z.enum(["gateway", "local"]).default("gateway"),

  // With a token set, adding and removing documents needs it ("Authorization: Bearer ...").
  // Without one, anyone who can reach the app can change the library.
  WRITE_TOKEN: z.string().min(16).optional(),
  // How many proxies of yours are in front of the app. Zero means clients connect directly, and
  // the address in X-Forwarded-For, which they can write themselves, is ignored.
  TRUSTED_PROXIES: z.coerce.number().int().min(0).default(0),

  // Chunks farther than this from the question don't count as an answer source. Left unset,
  // it's 0.8 for a model's embeddings and 0.88 for the word-matching local ones, whose
  // distances run higher because a short question shares few words with any passage.
  MAX_DISTANCE: z.coerce.number().positive().optional(),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  // Compose passes unset variables as empty strings; treat those as not set.
  const set = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ""));
  const config = schema.parse(set);
  if (config.EMBEDDINGS === "gateway" && (!config.LLM_BASE_URL || !config.EMBEDDING_MODEL)) {
    throw new Error("Set LLM_BASE_URL and EMBEDDING_MODEL, or EMBEDDINGS=local.");
  }
  return config;
}
