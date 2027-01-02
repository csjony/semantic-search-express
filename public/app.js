// Plain DOM code. Every value from the server is set with textContent, never innerHTML,
// and highlights are built from text nodes, so a document can't inject markup.
const $ = (id) => document.getElementById(id);
let info = { answers: false, embeddings: "gateway", maxDistance: 0.8 };
let documents = [];

async function api(path, options = {}) {
  const key = $("library-key").value;
  const headers = { "Content-Type": "application/json", ...(options.method && key ? { Authorization: `Bearer ${key}` } : {}) };
  const res = await fetch(path, { headers, ...options });
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(body?.issues?.join(" ") || body?.error || "Request failed");
  return body;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function showError(message) {
  $("error").textContent = message;
  $("error").classList.toggle("hidden", !message);
}

const STOP = new Set("a an and are as at be by can do does for from how i if in is it my of on or so the to we what when where which who why will with you your".split(" "));
const words = (q) => [...new Set((q.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => w.length > 1 && !STOP.has(w)))];

/** Appends text to a node with the query's words wrapped in <mark>, using text nodes only. */
function highlight(node, text, terms) {
  if (!terms.length) return node.append(text);
  const re = new RegExp(`\\b(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`, "giu");
  let last = 0;
  for (const m of text.matchAll(re)) {
    node.append(text.slice(last, m.index));
    node.append(el("mark", "rounded bg-amber-100 px-0.5 text-inherit", m[0]));
    last = m.index + m[0].length;
  }
  node.append(text.slice(last));
}

function relevance(distance) {
  // Cosine distance: 0 is identical, 1 is unrelated. Shown as a 0 to 100 match.
  return Math.max(0, Math.round((1 - distance) * 100));
}

function resultItem(r, i, terms, cited) {
  const li = el("li", "rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200");
  li.id = `source-${i + 1}`;
  const head = el("div", "flex flex-wrap items-center gap-2 text-sm");
  head.append(el("span", "grid h-6 w-6 place-items-center rounded-full bg-cyan-900 text-xs font-semibold text-white", String(i + 1)));
  const open = el("button", "font-medium text-cyan-900 hover:underline", r.title);
  open.type = "button";
  open.addEventListener("click", () => openDocument(r.docId, r.chunk));
  head.append(open, el("span", "text-slate-600", `part ${r.chunk + 1}`));
  if (cited) head.append(el("span", "rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700 ring-1 ring-emerald-200", "cited"));
  if (r.distance > info.maxDistance) head.append(el("span", "rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600", "too far to cite"));
  const score = el("span", "ml-auto flex items-center gap-2 text-xs text-slate-600");
  const meter = el("meter", "h-2 w-24");
  meter.min = 0; meter.max = 100; meter.low = 20; meter.high = 50; meter.optimum = 100;
  meter.value = relevance(r.distance);
  score.append(meter, `${relevance(r.distance)}% match · distance ${r.distance.toFixed(3)}`);
  head.append(score);
  li.append(head);
  if (r.text) {
    const p = el("p", "mt-2 leading-relaxed text-slate-700");
    highlight(p, r.text, terms);
    li.append(p);
  }
  return li;
}

function showResults(items, q, cited = new Set()) {
  const terms = words(q);
  $("results").replaceChildren(...items.map((r, i) => resultItem(r, i, terms, cited.has(i + 1))));
  $("summary").textContent = items.length
    ? `${items.length} closest passage${items.length === 1 ? "" : "s"}${$("scope").value ? ` in ${$("scope").selectedOptions[0].textContent}` : ""}`
    : "Nothing found.";
}

/** Shows an answer with each [n] as a link to its source below. */
function showAnswer(text) {
  const p = $("answer-text");
  p.replaceChildren();
  let last = 0;
  for (const m of text.matchAll(/\[(\d+)\]/g)) {
    p.append(text.slice(last, m.index));
    const a = el("a", "mx-0.5 rounded bg-cyan-900 px-1.5 text-xs font-semibold text-white no-underline", m[1]);
    a.href = `#source-${m[1]}`;
    p.append(a);
    last = m.index + m[0].length;
  }
  p.append(text.slice(last));
  $("answer").classList.remove("hidden");
}

$("ask-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = $("question").value.trim();
  const mode = e.submitter?.value ?? "search";
  const doc = $("scope").value;
  $("answer").classList.add("hidden");
  showError("");
  try {
    if (mode === "search") {
      const params = new URLSearchParams({ q, limit: "6", ...(doc ? { doc } : {}) });
      const { results } = await api(`/api/search?${params}`);
      showResults(results, q);
    } else {
      const res = await api("/api/ask", { method: "POST", body: JSON.stringify({ question: q, ...(doc ? { doc } : {}) }) });
      showAnswer(res.answer);
      showResults(res.sources, q, new Set(res.cited));
    }
  } catch (err) {
    showError(err.message);
  }
});

async function openDocument(id, focus) {
  try {
    const doc = await api(`/api/documents/${id}`);
    $("viewer-title").textContent = doc.title;
    $("viewer-meta").textContent = `${doc.chunks.length} part${doc.chunks.length === 1 ? "" : "s"}`;
    $("viewer-chunks").replaceChildren(
      ...doc.chunks.map((c) => {
        const li = el("li", `rounded-lg p-3 ring-1 ${c.index === focus ? "bg-amber-50 ring-amber-300" : "ring-slate-200"}`);
        li.append(el("div", "mb-1 text-xs font-medium text-slate-600", `Part ${c.index + 1} · ${c.text.length} characters`));
        li.append(el("p", "whitespace-pre-wrap text-sm leading-relaxed", c.text));
        return li;
      }),
    );
    $("viewer").classList.remove("hidden");
    $("viewer").scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (err) {
    showError(err.message);
  }
}
$("viewer-close").addEventListener("click", () => $("viewer").classList.add("hidden"));

async function removeDocument(doc) {
  if (!confirm(`Remove "${doc.title}" and its ${doc.chunks} parts?`)) return;
  try {
    await api(`/api/documents/${doc.id}`, { method: "DELETE" });
    await loadLibrary();
  } catch (err) {
    showError(err.message);
  }
}

async function loadLibrary() {
  ({ documents } = await api("/api/documents"));
  const total = documents.reduce((n, d) => n + d.chunks, 0);
  $("lib-count").textContent = `${documents.length} docs · ${total} parts`;
  $("lib-empty").classList.toggle("hidden", documents.length > 0);
  $("library").replaceChildren(
    ...documents.map((d) => {
      const li = el("li", "group flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-slate-50");
      const open = el("button", "min-w-0 flex-1 text-left");
      open.type = "button";
      open.append(el("span", "block truncate text-sm font-medium", d.title));
      open.append(el("span", "block text-xs text-slate-600", `${d.chunks} part${d.chunks === 1 ? "" : "s"} · ${(d.characters / 1000).toFixed(1)}k characters`));
      open.addEventListener("click", () => openDocument(d.id));
      const del = el("button", "rounded px-2 py-1 text-xs text-slate-600 hover:bg-rose-50 hover:text-rose-700", "Remove");
      del.type = "button";
      del.setAttribute("aria-label", `Remove ${d.title}`);
      del.addEventListener("click", () => removeDocument(d));
      li.append(open, del);
      return li;
    }),
  );
  const scope = $("scope");
  const current = scope.value;
  scope.replaceChildren(el("option", null, "All documents"), ...documents.map((d) => Object.assign(el("option", null, d.title), { value: d.id })));
  scope.options[0].value = "";
  scope.value = documents.some((d) => d.id === current) ? current : "";
}

$("doc-file").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (file.size > 200_000) return void ($("doc-status").textContent = "That file is over 200 KB.");
  $("doc-text").value = await file.text();
  if (!$("doc-title").value) $("doc-title").value = file.name.replace(/\.(txt|md)$/i, "");
});

$("doc-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  $("doc-status").textContent = "Adding…";
  try {
    const res = await api("/api/documents", {
      method: "POST",
      body: JSON.stringify({ title: form.get("title"), text: form.get("text") }),
    });
    $("doc-status").textContent = `Added in ${res.chunks} part${res.chunks === 1 ? "" : "s"}.`;
    e.target.reset();
    await loadLibrary();
  } catch (err) {
    $("doc-status").textContent = err.message;
  }
});

async function start() {
  info = await api("/api/info");
  $("mode").textContent = info.embeddings === "local" ? "Offline word-hash embeddings" : "Model embeddings";
  $("library-lock").classList.toggle("hidden", !info.locked);
  $("ask-button").disabled = !info.answers;
  $("ask-note").textContent = info.answers ? "" : "Answers are off: no model is configured.";
  await loadLibrary();
  document.body.dataset.ready = "1";
}
start().catch((err) => showError(err.message));
