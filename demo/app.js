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
    "while who why will with would you your").split(" "),
);
function stem(word) {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (word.length > 5 && word.endsWith("ing")) return word.slice(0, -3);
  if (word.length > 4 && word.endsWith("ed")) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}
function terms(text) {
  const words = (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !STOP_WORDS.has(w)).map(stem);
  return [...words, ...words.slice(1).map((w, i) => `${words[i]} ${w}`)];
}
const enc = new TextEncoder();
const hashCache = new Map();
async function hash(term) {
  if (!hashCache.has(term)) hashCache.set(term, new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(term))));
  return hashCache.get(term);
}
async function embed(text, dims = 512) {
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

let data;
let index = []; // { docId, title, chunk, text, vector }

async function search(q, limit = 5) {
  const qv = await embed(q);
  return index
    .map((c) => ({ ...c, distance: 1 - c.vector.reduce((s, x, i) => s + x * qv[i], 0) }))
    .sort((a, b) => a.distance - b.distance || a.title.localeCompare(b.title) || a.chunk - b.chunk)
    .slice(0, limit);
}

const STOP_MARK = STOP_WORDS;
function marked(text, q) {
  const wanted = new Set((q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !STOP_MARK.has(w)).map(stem));
  return esc(text).replace(/[\p{L}\p{N}]+/gu, (w) => (wanted.has(stem(w.toLowerCase())) ? `<mark>${w}</mark>` : w));
}

async function run(q) {
  $("q").value = q;
  const hits = await search(q);
  const max = data.maxDistance;
  const sources = hits.filter((h) => h.distance <= max);
  $("summary").textContent = `Closest passages for “${q}”`;
  $("hits").innerHTML = hits
    .map((h, i) => {
      const n = sources.indexOf(h) + 1;
      const pct = Math.max(0, Math.round((1 - h.distance) * 100));
      return `<li class="hit${h.distance > max ? " far" : ""}"><div class="head">
        <span class="num${n ? "" : " off"}">${n || "·"}</span><span class="title">${esc(h.title)}</span><span class="tag">part ${h.chunk + 1}</span>
        ${h.distance > max ? '<span class="tag">too far to cite</span>' : ""}
        <span class="score"><span class="meter"><i style="width:${pct}%"></i></span>${h.distance.toFixed(3)}</span></div>
        <p>${marked(h.text, q)}</p></li>`;
    })
    .join("");
  if (sources.length) {
    $("gate").innerHTML = `<div class="gate yes"><b>Answers from ${sources.length} source${sources.length === 1 ? "" : "s"}</b>${sources.length} passage${sources.length === 1 ? " is" : "s are"} within distance ${max} of the question, so the app sends ${sources.length === 1 ? "it" : "them"} to the model as numbered sources and asks for an answer that cites them, like [1].</div>`;
    $("prompt").textContent = `system:\n${data.system}\n\nuser:\n${buildPrompt(q, sources)}`;
    $("prompt-box").hidden = false;
  } else {
    $("gate").innerHTML = `<div class="gate no"><b>No model call</b>Nothing is within distance ${max}, so the app doesn't ask the model at all and replies: “${esc(data.noAnswer)}” That way it can't make an answer up.</div>`;
    $("prompt-box").hidden = true;
  }
  showRecorded(q);
}

// The real /api/ask answer to a sample question, recorded in CI with a small open model.
function showRecorded(q) {
  const s = data.searches.find((x) => x.q === q.trim());
  const r = s?.recorded;
  if (!data.model) { $("recorded").innerHTML = ""; return; }
  $("answer-note").innerHTML = r
    ? `Recorded, not live: CI asked the running app this question with <code>${esc(data.model)}</code>, a small open model running on the CI machine's processor (this answer took ${r.seconds} s there, where a hosted model would be much quicker), so the page needs no API key. In production the app uses whatever model its gateway serves.`
    : `Writing a new answer needs a model, so for your own question this page stops at the prompt. The sample questions above have answers recorded in CI.`;
  if (!r) { $("recorded").innerHTML = ""; return; }
  const text = esc(r.answer).replace(/\[(\d+)\]/g, '<sup class="cite">[$1]</sup>');
  $("recorded").innerHTML = `<div class="rec${r.grounded ? "" : " nf"}"><div class="rhead"><b>${r.grounded ? "The app's answer" : "No answer from the sources"}</b></div><p>${text}</p></div>`;
}

function showDoc(i) {
  const doc = data.documents[i];
  [...$("doctabs").children].forEach((b, j) => b.classList.toggle("on", j === i));
  $("chunklist").innerHTML = doc.chunks
    .map((text, j) => {
      // The overlap is where this part starts with the end of the previous one.
      let ov = 0;
      if (j > 0) {
        const prev = doc.chunks[j - 1];
        for (let n = Math.min(prev.length, text.length); n > 0; n--) if (prev.endsWith(text.slice(0, n))) { ov = n; break; }
      }
      const t = terms(`${doc.title}\n${text}`);
      return `<div class="chunk"><div class="meta"><b>Part ${j + 1}</b><span>${text.length} characters</span>${ov ? `<span>${ov} repeated from part ${j}</span>` : ""}<span>${t.length} terms</span></div>
        ${ov ? `<span class="ov">${esc(text.slice(0, ov))}</span>` : ""}${esc(text.slice(ov))}
        <div class="terms">${t.slice(0, 14).map((x) => `<span>${esc(x)}</span>`).join("")}<span>…</span></div></div>`;
    })
    .join("");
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
    const sources = mine.filter((h) => h.distance <= data.maxDistance);
    const promptSame = (s.prompt ?? null) === (sources.length ? buildPrompt(s.q, sources) : null);
    if (same && promptSame) passed++;
    rows.push(`<tr><td>${esc(s.q)}</td><td>${esc(title)} · part ${top.chunk + 1}</td><td class="mono">${top.distance.toFixed(4)}</td><td class="${same && promptSame ? "ok" : "bad"}">${same && promptSame ? "✓ same 5 passages" : "✗ differs"}</td></tr>`);
  }
  $("checks").innerHTML = rows.join("");
  const built = new Date(data.built).toISOString().slice(0, 16).replace("T", " ");
  $("check-note").textContent = `CI ran these ${data.searches.length} questions through the app's /api/search on ${built} UTC, against ChromaDB. This page ranked the same five passages for ${passed} of ${data.searches.length}, with the same distances, and built the same prompt.`;
  document.body.dataset.parity = `${passed}/${data.searches.length}`;
}

async function main() {
  data = await (await fetch("data.json")).json();
  for (const d of data.documents) {
    for (const [j, text] of d.chunks.entries()) {
      // The app embeds each chunk with its document's title in front.
      index.push({ docId: d.id, title: d.title, chunk: j, text, vector: await embed(`${d.title}\n${text}`) });
    }
  }
  $("samples").innerHTML = data.searches.map((s, i) => `<button type="button" data-i="${i}">${esc(s.q)}</button>`).join("");
  $("samples").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) run(data.searches[Number(b.dataset.i)].q); });
  $("form").addEventListener("submit", (e) => { e.preventDefault(); const q = $("q").value.trim(); if (q) run(q); });
  $("doctabs").innerHTML = data.documents.map((d, i) => `<button type="button">${esc(d.title)}</button>`).join("");
  $("doctabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) showDoc([...$("doctabs").children].indexOf(b)); });
  showDoc(0);
  await run(data.searches[0].q);
  await check();
  document.body.dataset.ready = "1";
}
main();
