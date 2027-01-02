// How good is the search? Asks a running copy of the app, loaded with the sample help pages, each
// question in questions.json and counts how often the right page comes first, how often it is among
// the sources an answer would use, and how often a question no page answers finds no source at all.
//   npx tsx evals/retrieval.ts <app url> [lowest share right first] [lowest share with no source]
import { readFileSync, realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { closeEnough } from "../src/rag.js";

type Question = { q: string; page: string | null };
type Hit = { title: string; distance: number };
export interface Score {
  answerable: number;
  first: number;
  amongSources: number;
  unanswerable: number;
  noSource: number;
  /** Each question, the page the search put first if it was close enough to use, and whether that's right. */
  rows: { q: string; page: string | null; found: string | null; ok: boolean }[];
  misses: string[];
}

const questions = JSON.parse(readFileSync(new URL("questions.json", import.meta.url), "utf8")) as Question[];

export async function score(search: (q: string) => Promise<Hit[]>, maxDistance: number): Promise<Score> {
  const s: Score = { answerable: 0, first: 0, amongSources: 0, unanswerable: 0, noSource: 0, rows: [], misses: [] };
  for (const { q, page } of questions) {
    const hits = await search(q);
    const sources = closeEnough(hits, maxDistance);
    const found = sources[0]?.title ?? null;
    s.rows.push({ q, page, found, ok: found === page });
    const nearest = hits[0] ? `${hits[0].title} at ${hits[0].distance.toFixed(2)}` : "nothing";
    if (page === null) {
      s.unanswerable++;
      if (sources.length === 0) s.noSource++;
      else s.misses.push(`${q} -> should find nothing, found ${nearest}`);
      continue;
    }
    s.answerable++;
    if (hits[0]?.title === page) s.first++;
    if (sources.some((h) => h.title === page)) s.amongSources++;
    else s.misses.push(`${q} -> should use ${page}, nearest is ${nearest}`);
  }
  return s;
}

export async function scoreApp(base: string): Promise<Score> {
  const get = async <T>(path: string) => {
    const res = await fetch(new URL(path, base));
    if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return (await res.json()) as T;
  };
  const { maxDistance } = await get<{ maxDistance: number }>("/api/info");
  return score(async (q) => {
    // Stay under the app's own limit of 60 searches a minute.
    await new Promise((r) => setTimeout(r, 1100));
    return (await get<{ results: Hit[] }>(`/api/search?${new URLSearchParams({ q, limit: "5" })}`)).results;
  }, maxDistance);
}

export const report = (s: Score) =>
  [
    `right page first:          ${s.first} of ${s.answerable}`,
    `right page among sources:  ${s.amongSources} of ${s.answerable}`,
    `no source when none fits:  ${s.noSource} of ${s.unanswerable}`,
    ...s.misses.map((m) => `  ${m}`),
  ].join("\n");

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [base = "http://localhost:3000", first = "0", none = "0"] = process.argv.slice(2);
  void scoreApp(base).then((s) => {
    console.log(report(s));
    if (s.first / s.answerable < Number(first) || s.noSource / s.unanswerable < Number(none)) process.exitCode = 1;
  });
}
