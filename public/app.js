// Plain DOM code; every value from the server is set with textContent, never innerHTML.
const $ = (id) => document.getElementById(id);

async function api(path, options = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...options });
  const body = res.status === 204 ? null : await res.json();
  if (!res.ok) throw new Error(body?.error ?? "Request failed");
  return body;
}

function showResults(items) {
  const list = $("results");
  list.replaceChildren(
    ...items.map((r) => {
      const li = document.createElement("li");
      li.className = "rounded-lg p-3 ring-1 ring-slate-200";
      const head = document.createElement("div");
      head.className = "text-sm text-slate-500";
      head.textContent = `${r.title} · part ${r.chunk + 1} · distance ${r.distance.toFixed(2)}`;
      const text = document.createElement("p");
      text.className = "mt-1";
      text.textContent = r.text ?? "";
      li.append(head, text);
      return li;
    }),
  );
}

$("ask-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const question = $("question").value.trim();
  const mode = e.submitter?.value ?? "ask";
  const answer = $("answer");
  answer.classList.add("hidden");
  try {
    if (mode === "search") {
      const { results } = await api(`/api/search?q=${encodeURIComponent(question)}`);
      showResults(results);
    } else {
      const res = await api("/api/ask", { method: "POST", body: JSON.stringify({ question }) });
      answer.textContent = res.answer;
      answer.classList.remove("hidden");
      showResults(res.sources.map((s) => ({ ...s, text: "" })));
    }
  } catch (err) {
    answer.textContent = err.message;
    answer.classList.remove("hidden");
  }
});

$("doc-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = new FormData(e.target);
  try {
    const res = await api("/api/documents", {
      method: "POST",
      body: JSON.stringify({ title: form.get("title"), text: form.get("text") }),
    });
    $("doc-status").textContent = `Added in ${res.chunks} part${res.chunks === 1 ? "" : "s"}.`;
    e.target.reset();
  } catch (err) {
    $("doc-status").textContent = err.message;
  }
});
