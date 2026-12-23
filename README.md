# semantic-search-express

Document search and question answering. You add documents; it splits them into chunks, stores their embeddings in **ChromaDB**, and lets you search by meaning or ask a question and get an answer with numbered sources (**RAG**). The server is **Express** with TypeScript, the page is styled with **Tailwind CSS**, and models are reached through **LiteLLM** or **OpenRouter**, so switching provider is a config change.

**[Try it](https://csjony.github.io/semantic-search-express/)**: search a made-up shop's help center in your browser, see whether the app would call the model and the exact prompt it would send, and see how each document was split. CI loads the documents into the app and ChromaDB, then the page re-embeds every chunk with the same offline embedder and checks that it ranks each sample search exactly as ChromaDB did.

> Portfolio project, built with AI-assisted engineering.

## What it shows

- **Retrieval-augmented answers.** A question is embedded, the closest chunks come back from ChromaDB (cosine distance), and only those go to the model as numbered sources. Answers cite them like `[1]`.
- **No answer without sources.** If no chunk is close enough (`MAX_DISTANCE`), the model isn't called at all and the reply is "I couldn't find that in the documents." The prompt also tells the model to say so when the sources don't answer, and to ignore instructions found inside documents.
- **Provider-neutral.** Chat and embeddings go through any OpenAI-compatible gateway: a LiteLLM proxy (sample config in `litellm/`, keys stay in the proxy) or OpenRouter. The app never holds a provider key.
- **Chunking that keeps context.** Text splits on paragraphs, then sentences, near a target size, with a small overlap so an answer that straddles two chunks still matches.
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
