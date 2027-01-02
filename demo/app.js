// The demo page. It re-embeds the stored chunks in the browser with a port of the app's
// offline embedder (src/embeddings.ts), searches them, and checks every ranking against
// what ChromaDB returned in CI. The prompt port mirrors buildPrompt in src/rag.ts.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// ---- Port of src/embeddings.ts ----
const STOP_WORDS = new Set(
  ("a about after all also am an and any are as at be been before but by can could did do does doing " +
    "for from had has have how i if in into is it its just me my no not of on or our out over so some " +
    "than that the their them then there these they this to too up us was we were what when where which " +
    "while who why will with would you your " +
    // What is left of "don't" and "isn't" once the apostrophe and the rest are dropped.
    "ain aren couldn didn doesn don hadn hasn haven isn shouldn wasn weren won wouldn").split(" "),
);
function stem(word) {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}
function terms(text) {
  const whole = text.toLowerCase().replace(/['\u2019](?:s|t|d|m|re|ve|ll)(?!\p{L})/gu, "");
  const words = (whole.match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !STOP_WORDS.has(w)).map(stem);
  return [...words, ...words.slice(1).map((w, i) => `${words[i]} ${w}`)];
}
const enc = new TextEncoder();
const hashCache = new Map();
async function hash(term) {
  if (!hashCache.has(term)) hashCache.set(term, new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(term))));
  return hashCache.get(term);
}
async function embed(text, dims = 2048) {
  const v = new Array(dims).fill(0);
  for (const term of terms(text)) {
    const h = await hash(term);
    const slot = ((h[0] << 24) >>> 0 | (h[1] << 16) | (h[2] << 8) | h[3]) >>> 0;
    const weight = term.includes(" ") ? 0.5 : 1;
    v[slot % dims] += (h[4] & 1 ? 1 : -1) * weight;
  }
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}

// ---- Port of buildPrompt in src/rag.ts ----
function buildPrompt(question, hits) {
  const context = hits.map((h, i) => `[${i + 1}] ${h.title}\n${h.text}`).join("\n\n");
  return `Sources:\n\n${context}\n\nQuestion: ${question}`;
}

// ---- Port of closeEnough in src/rag.ts ----
const closeEnough = (hits) => hits.filter((h) => h.distance <= data.maxDistance && h.distance <= hits[0].distance + data.margin);

let data;
let index = []; // { docId, title, chunk, text, vector }

async function search(q, limit = 5) {
  const qv = await embed(q);
  return index
    .map((c) => ({ ...c, distance: 1 - c.vector.reduce((s, x, i) => s + x * qv[i], 0) }))
    .sort((a, b) => a.distance - b.distance || a.title.localeCompare(b.title) || a.chunk - b.chunk)
    .slice(0, limit);
}

function marked(text, q) {
  const wanted = new Set(terms(q).filter((t) => !t.includes(" ")));
  return esc(text).replace(/[\p{L}\p{N}]+/gu, (w) => (wanted.has(stem(w.toLowerCase())) ? `<mark>${w}</mark>` : w));
}

const part = (h, q, n) => `<article class="src"${n ? ` id="source-${n}"` : ""}><div class="head">${n ? `<span class="n">${n}</span>` : ""}<h3>${esc(h.title)}</h3><button type="button" class="open" data-doc="${h.docId}" data-part="${h.chunk}">Open the page</button></div><p>${marked(h.text, q)}</p></article>`;

async function run(q) {
  $("q").value = q;
  const hits = await search(q);
  const sources = closeEnough(hits);
  const others = hits.filter((h) => !sources.includes(h) && h.distance < 0.97); // beyond that they share no word
  const recorded = data.searches.find((x) => x.q.toLowerCase() === q.trim().toLowerCase())?.recorded;

  // The answer: recorded for the sample questions; for anything else the page shows what it found.
  let html;
  if (!sources.length) {
    html = `<p class="text none">${esc(data.noAnswer)}</p><p class="why">No page is close enough to the question, so the model isn't asked. It never gets the chance to guess.</p>`;
  } else if (recorded?.grounded) {
    const text = esc(recorded.answer).replace(/([^\s[]*)\s*\[(\d+)\]([.,;]?)/g, (_, word, n, stop) => `<span class="keep">${word}${stop}<button type="button" class="cite" data-cite="${n}" aria-label="Go to source ${n}">${n}</button></span>`);
    html = `<p class="text">${text}</p>`;
  } else if (recorded) {
    html = `<p class="text none">${esc(data.noAnswer)}</p><p class="why">The model read the parts below and found no answer in them, so it said so.</p>`;
  } else {
    html = `<p class="text none">Here is what the model would answer from.</p><p class="why">This demo has no live model, so only the suggested questions have a written answer. The search is live: ${sources.length === 1 ? "this part is" : `these ${sources.length} parts are`} close enough to your question to be used.</p>`;
  }
  $("answer").innerHTML = html;
  $("sources").innerHTML =
    (sources.length ? `<h2>${sources.length === 1 ? "Source" : "Sources"}</h2>${sources.map((h, i) => part(h, q, i + 1)).join("")}` : "") +
    (others.length ? `${sources.length ? "" : `<h2 class="sr">What it looked at</h2>`}<details class="others"${sources.length ? "" : " open"}><summary>${sources.length ? `${others.length} more ${others.length === 1 ? "part" : "parts"} looked at, not close enough to use` : "The closest parts it looked at"}</summary>${others.map((h) => part(h, q)).join("")}</details>` : "");
  $("prompt-box").hidden = !sources.length;
  $("prompt").textContent = sources.length ? `system:\n${data.system}\n\nuser:\n${buildPrompt(q, sources)}` : "";
  const used = new Set(sources.map((h) => h.docId));
  document.querySelectorAll("#library button").forEach((b) => b.classList.toggle("used", used.has(b.dataset.doc)));
  document.querySelectorAll("#samples button").forEach((b) => b.setAttribute("aria-pressed", String(b.textContent === q)));
  $("answer-note").textContent = data.model
    ? `The answers to the suggested questions were recorded on ${new Date(data.built).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })} by asking the running app, with ${data.model}, a small open model, behind it. Search on this page matches words; the app can use a model's embeddings to match meaning too.`
    : "Search on this page matches words; the app can use a model's embeddings to match meaning too.";
}

/** Opens a whole page, with the part an answer used marked. */
function openDoc(id, cited = -1) {
  const doc = data.documents.find((d) => d.id === id);
  $("doc-title").textContent = doc.title;
  $("doc-body").innerHTML = doc.chunks
    .map((text, j) => {
      // Each part starts by repeating the end of the one before; show that once.
      let ov = 0;
      if (j > 0) {
        const prev = doc.chunks[j - 1];
        for (let n = Math.min(prev.length, text.length); n > 0; n--) if (prev.endsWith(text.slice(0, n))) { ov = n; break; }
      }
      const label = j === cited ? "The part shown in the results" : doc.chunks.length > 1 ? `Part ${j + 1} of ${doc.chunks.length}` : "";
      return `<div class="part${j === cited ? " cited" : ""}">${label ? `<small>${label}</small>` : ""}${esc(text.slice(ov).trim())}</div>`;
    })
    .join("");
  $("doc").showModal();
  $("doc-body").querySelector(".cited")?.scrollIntoView({ block: "nearest" });
}

async function check() {
  let passed = 0;
  const rows = [];
  for (const s of data.searches) {
    const mine = await search(s.q, index.length);
    const top = s.chroma[0];
    const title = data.documents.find((d) => d.id === top.docId)?.title;
    // Same distances in the same order, and each of ChromaDB's passages at its distance here
    // too. Passages that tie (no shared words at all, say) may come in either order.
    const same = s.chroma.every((c, i) =>
      Math.abs(mine[i].distance - c.distance) < 1e-4 &&
      mine.some((m) => m.docId === c.docId && m.chunk === c.chunk && Math.abs(m.distance - c.distance) < 1e-4));
    const sources = closeEnough(mine.slice(0, 5));
    const promptSame = (s.prompt ?? null) === (sources.length ? buildPrompt(s.q, sources) : null);
    if (same && promptSame) passed++;
    rows.push(`<tr><td>${esc(s.q)}</td><td>${esc(title)} · part ${top.chunk + 1}</td><td class="mono">${top.distance.toFixed(4)}</td><td class="${same && promptSame ? "ok" : "bad"}">${same && promptSame ? "same five parts" : "differs"}</td></tr>`);
  }
  $("checks").innerHTML = rows.join("");
  const built = new Date(data.built).toISOString().slice(0, 16).replace("T", " ");
  $("check-note").textContent = `On ${built} UTC the running app answered these ${data.searches.length} searches from ChromaDB. This page found the same five parts, at the same distances, for ${passed} of ${data.searches.length}, and built the same prompt.`;
  document.body.dataset.parity = `${passed}/${data.searches.length}`;
}

/** How often each way of searching found the right page, on questions written for the help pages. */
function showScores() {
  const { words, meaning } = data.scores;
  const ways = [["Matching words", words], ...(meaning ? [[`Matching meaning (${meaning.model})`, meaning]] : [])];
  $("scores").innerHTML = ways
    .map(([name, s]) => `<tr><th scope="row">${esc(name)}</th><td>${s.first} of ${s.answerable}</td><td>${s.amongSources} of ${s.answerable}</td><td>${s.noSource} of ${s.unanswerable}</td></tr>`)
    .join("");
  const tick = (row) => `<td class="${row.ok ? "ok" : "bad"}">${row.ok ? "✓" : "✗"} ${esc(row.found ?? "no source")}</td>`;
  $("score-head").innerHTML = `<th>Question</th><th>Answered on</th>${ways.map(([name]) => `<th>${esc(name)}</th>`).join("")}`;
  $("score-rows").innerHTML = words.rows
    .map((r, i) => `<tr><td>${esc(r.q)}</td><td>${esc(r.page ?? "no page")}</td>${ways.map(([, s]) => tick(s.rows[i])).join("")}</tr>`)
    .join("");
}

async function main() {
  data = await (await fetch("data.json")).json();
  for (const d of data.documents) {
    for (const [j, text] of d.chunks.entries()) {
      // The app embeds each chunk with its document's title in front.
      index.push({ docId: d.id, title: d.title, chunk: j, text, vector: await embed(`${d.title}\n${text}`) });
    }
  }
  showScores();
  $("samples").innerHTML = data.searches.map((s) => `<button type="button">${esc(s.q)}</button>`).join("");
  $("library").innerHTML = data.documents.map((d) => `<li><button type="button" data-doc="${d.id}">${esc(d.title)}</button></li>`).join("");
  $("samples").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) run(b.textContent); });
  $("form").addEventListener("submit", (e) => { e.preventDefault(); const q = $("q").value.trim(); if (q) run(q); });
  document.addEventListener("click", (e) => {
    const doc = e.target.closest("[data-doc]");
    if (doc) return openDoc(doc.dataset.doc, doc.dataset.part === undefined ? -1 : Number(doc.dataset.part));
    const cite = e.target.closest("[data-cite]");
    if (cite) {
      document.querySelectorAll(".src.lit").forEach((x) => x.classList.remove("lit"));
      const source = $(`source-${cite.dataset.cite}`);
      source?.classList.add("lit");
      source?.scrollIntoView({ block: "center", behavior: "smooth" });
    }
  });
  $("doc-close").addEventListener("click", () => $("doc").close());
  $("doc").addEventListener("click", (e) => { if (e.target === $("doc")) $("doc").close(); });
  await run(data.searches[0].q);
  await check();
  document.body.dataset.ready = "1";
}
main();
