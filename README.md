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
- Answering only when the sources support it: when nothing is close enough, the model isn't called, and an answer that cites no real source isn't shown.
- Search quality that is measured: 40 questions, scored for word matching and for a model's embeddings on every build.
- Provider-independent model access through LiteLLM or OpenRouter.
- Tests for chunking, embeddings, citations and the API, and the whole stack started in CI.

**Code worth reading**

| File | Why |
| --- | --- |
| [`src/chunk.ts`](src/chunk.ts) | Splitting text into overlapping chunks on paragraph and sentence boundaries |
| [`src/store.ts`](src/store.ts) | ChromaDB storage and filtered search |
| [`src/rag.ts`](src/rag.ts) | The prompt with numbered sources, when to skip the model, and checking its citations |
| [`evals/retrieval.ts`](evals/retrieval.ts) | How often the right page is found, and how often nothing is when nothing fits |
| [`src/embeddings.ts`](src/embeddings.ts) | The offline embedder used in tests and the demo |
| [`src/app.ts`](src/app.ts) | The Express API |

## What it shows

- **Retrieval-augmented answers.** A question is embedded, the closest chunks come back from ChromaDB (cosine distance), and only those go to the model as numbered sources. Answers cite them like `[1]`. You can ask the whole library or one document.
- **No answer without sources.** Only chunks close to the question, and not far behind the best match, count as sources. If none is close enough (`MAX_DISTANCE`), the model isn't called at all and the reply is "I couldn't find that in the documents." The prompt also tells the model to say so when the sources don't answer, and to ignore instructions found inside documents. Each citation is checked against the sources that were sent: numbers that point nowhere are removed, and an answer left with none is asked for once more, then withheld.
- **Provider-neutral.** Chat and embeddings go through any OpenAI-compatible gateway: a LiteLLM proxy (sample config in `litellm/`, keys stay in the proxy) or OpenRouter. The app never holds a provider key.
- **Measured search.** `evals/` holds 34 questions about the sample pages, many in words the pages don't use, and 6 that no page answers. Matching words finds the right page first for 21 of the 34; with a small open embedding model (`all-minilm`) behind the gateway it is 31. Neither finds a source for the 6. CI fails when the search gets worse, and the demo page shows both scores, measured again on every build.
- **Chunking that keeps context.** Text splits on paragraphs, then sentences (`Intl.Segmenter`, so `4.95 GBP` stays whole), near a target size. A split paragraph repeats its last sentence in the next chunk, so an answer that straddles the two still matches and no chunk starts mid-sentence.
- **Works offline too.** `EMBEDDINGS=local` swaps in a built-in hashing embedder (content words, lightly stemmed, plus word pairs): free and deterministic, good for tests and demos, but it matches words, not meaning. A collection remembers which embedder filled it, and the app won't search it with another.
- **A library, not just a search box.** The page lists every document with its size, opens a document to show its parts, searches within one document, marks the matching words in each result and links each `[n]` in an answer to its source.
- **Guarded.** zod validation on every input, a rate limit per client address, an optional key for changing the library (`WRITE_TOKEN`; without one the server warns that anyone can), a strict Content-Security-Policy, and a browser script that only ever sets text, never HTML.
- **Tests on a real ChromaDB.** Chunking, ranking, the RAG flow and the HTTP API run against ChromaDB in CI, with the model faked so tests cost nothing.

## API

| Method | Path | What it does |
|---|---|---|
| POST | `/api/documents` | Add a document (`title`, `text`); returns its id and chunk count. Needs the key, if one is set |
| GET | `/api/documents` | Every document with its chunk and character counts |
| GET | `/api/documents/{id}` | One document's chunks, in order |
| DELETE | `/api/documents/{id}` | Remove a document and its chunks. Needs the key, if one is set |
| GET | `/api/search?q=&limit=&doc=` | Closest chunks with their distance, optionally within one document |
| POST | `/api/ask` | Answer a `question` from the documents, or from one (`doc`), with its `sources` and the numbers it `cited` |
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
npx tsx evals/retrieval.ts http://localhost:3000   # scores a running copy that holds the demo's pages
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
evals/              questions with the page that answers them, and the scoring
```
