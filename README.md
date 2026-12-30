<div align="center">

# Document search

**Search documents by meaning and get answers with numbered sources: Express, ChromaDB and RAG, with models through LiteLLM or OpenRouter.**

<p><a href="https://csjony.github.io/semantic-search-express/"><img alt="Try it" src="https://img.shields.io/badge/Try%20it-in%20your%20browser-123b4a?style=for-the-badge"></a></p>

<p><a href="https://github.com/csjony/semantic-search-express/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/csjony/semantic-search-express/actions/workflows/ci.yml/badge.svg"></a>
<a href="https://github.com/csjony/semantic-search-express/actions/workflows/pages.yml"><img alt="Demo site build" src="https://github.com/csjony/semantic-search-express/actions/workflows/pages.yml/badge.svg"></a><br>
<img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white">
<img alt="Express" src="https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white">
<img alt="ChromaDB" src="https://img.shields.io/badge/ChromaDB-FF6446?style=flat-square">
<img alt="Tailwind CSS" src="https://img.shields.io/badge/Tailwind%20CSS-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white">
<img alt="Vitest" src="https://img.shields.io/badge/Vitest-6E9F18?style=flat-square&logo=vitest&logoColor=white">
<img alt="license MIT" src="https://img.shields.io/badge/license%20MIT-64748b?style=flat-square"></p>

</div>

> Portfolio project, built with AI-assisted engineering.

![Document search walkthrough: a question answered with its source, the page it came from, and a question the documents can't answer](docs/walkthrough.gif)

The demo is a made-up shop's help center. Ask a question and the answer comes with numbered sources you can open, or a plain "I couldn't find that in the documents". The answers to the suggested questions are recorded from the running app; your own questions run the same search in your browser. CI loads the documents into the app and ChromaDB, and checks the page ranks them the same way.

## For reviewers

**What it shows, in 30 seconds**

- A complete RAG path: chunking with overlap, embeddings in ChromaDB, retrieval and a prompt that forces numbered citations.
- Answering only when the sources support it: when nothing is close enough, the model isn't called, so it can't make something up.
- Provider-independent model access through LiteLLM or OpenRouter.
- Tests for chunking, embeddings, prompts and the API.

**Code worth reading**

| File | Why |
| --- | --- |
| [`src/chunk.ts`](src/chunk.ts) | Splitting text into overlapping chunks on paragraph and sentence boundaries |
| [`src/store.ts`](src/store.ts) | ChromaDB storage and filtered search |
| [`src/rag.ts`](src/rag.ts#L43) | The prompt with numbered sources, and when to skip the model |
| [`src/embeddings.ts`](src/embeddings.ts) | The offline embedder used in tests and the demo |
| [`src/app.ts`](src/app.ts) | The Express API |

## What it shows

- **Retrieval-augmented answers.** A question is embedded, the closest chunks come back from ChromaDB (cosine distance), and only those go to the model as numbered sources. Answers cite them like `[1]`.
- **No answer without sources.** Only chunks close to the question, and not far behind the best match, count as sources. If none is close enough (`MAX_DISTANCE`), the model isn't called at all and the reply is "I couldn't find that in the documents." The prompt also tells the model to say so when the sources don't answer, and to ignore instructions found inside documents.
- **Provider-neutral.** Chat and embeddings go through any OpenAI-compatible gateway: a LiteLLM proxy (sample config in `litellm/`, keys stay in the proxy) or OpenRouter. The app never holds a provider key.
- **Chunking that keeps context.** Text splits on paragraphs, then sentences, near a target size. A split paragraph repeats its last sentence in the next chunk, so an answer that straddles the two still matches and no chunk starts mid-sentence.
- **Works offline too.** `EMBEDDINGS=local` swaps in a built-in hashing embedder (content words, lightly stemmed, plus word pairs): free and deterministic, good for tests and demos, but it matches words, not meaning.
- **A library, not just a search box.** The page lists every document with its size, opens a document to show its parts, searches within one document, marks the matching words in each result and links each `[n]` in an answer to its source.
- **Safe by default.** zod validation on every input, a per-IP rate limit, a strict Content-Security-Policy, and a browser script that only ever sets text, never HTML.
- **Tests on a real ChromaDB.** Chunking, ranking, the RAG flow and the HTTP API run against ChromaDB in CI, with the model faked so tests cost nothing.

## API

| Method | Path | What it does |
|---|---|---|
| POST | `/api/documents` | Add a document (`title`, `text`); returns its id and chunk count |
| GET | `/api/documents` | Every document with its chunk and character counts |
| GET | `/api/documents/{id}` | One document's chunks, in order |
| DELETE | `/api/documents/{id}` | Remove a document and its chunks |
| GET | `/api/search?q=&limit=&doc=` | Closest chunks with their distance, optionally within one document |
| POST | `/api/ask` | Answer a `question` from the documents, with sources |
| GET | `/api/info` | Whether answers are on, the embeddings in use and the distance cut-off |
| GET | `/healthz` | Up, and how many chunks are stored |

## Run it

Needs Node 22 and Docker.

```bash
docker run -d -p 8000:8000 chromadb/chroma
npm install
cp .env.example .env      # EMBEDDINGS=local works with no API key
npm run build && npm start
```

Open http://localhost:3000. For real semantic search and answers, point `LLM_BASE_URL` at a LiteLLM proxy or OpenRouter and set `LLM_MODEL` and `EMBEDDING_MODEL` (see `.env.example`).

Everything in Docker, with the optional LiteLLM proxy:

```bash
docker compose --profile litellm up --build
```

```bash
npm test          # needs ChromaDB on localhost:8000
npm run typecheck
```

## Layout

```
src/chunk.ts        splitting text into overlapping chunks
src/embeddings.ts   gateway embeddings and the offline hashing embedder
src/store.ts        ChromaDB collection: add, delete, search
src/rag.ts          answering from retrieved sources
src/app.ts          Express routes, validation, rate limits, headers
public/             the page (Tailwind) and its script
litellm/            sample LiteLLM proxy config
```
