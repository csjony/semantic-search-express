export interface Chunk {
  index: number;
  text: string;
}

// Knows that "4.95 GBP", ".env" and "example.com" don't end a sentence, and that "。" does.
const sentencesOf = new Intl.Segmenter("en", { granularity: "sentence" });

/**
 * Splits text into chunks of about `size` characters on paragraph and sentence
 * boundaries. When a long paragraph is split, the next chunk repeats the last sentence
 * (up to `overlap` characters), so an answer that spans the split still matches.
 */
export function chunkText(text: string, size = 320, overlap = 120): Chunk[] {
  const clean = text.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
  if (!clean) return [];

  const chunks: Chunk[] = [];
  let current = "";
  const flush = () => {
    if (current.trim()) chunks.push({ index: chunks.length, text: current.trim() });
    current = "";
  };

  for (const paragraph of clean.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)) {
    if (current) current += " ";
    if (paragraph.length <= size) {
      if (current.length + paragraph.length > size) flush();
      current += paragraph;
      continue;
    }
    // Too long on its own: split it into sentences, and any endless sentence into pieces.
    // Each keeps the space after it, so putting them back together changes nothing.
    let last = "";
    for (const sentence of sentences(paragraph).flatMap((s) => hardSplit(s, size))) {
      if (current && current.length + sentence.trim().length > size) {
        flush();
        if (last && last.length <= overlap && last.length + sentence.length <= size + overlap) current = last;
      }
      current += sentence;
      last = sentence;
    }
  }
  flush();
  return chunks;
}

function sentences(paragraph: string): string[] {
  const out: string[] = [];
  let joined = "";
  for (const { segment } of sentencesOf.segment(paragraph)) {
    joined += segment;
    // "example.com/a?b=1": a sentence that ends with no space after it hasn't ended, except in
    // languages that don't put one there.
    if (/[\s。！？]$/u.test(segment)) {
      out.push(joined);
      joined = "";
    }
  }
  return joined ? [...out, joined] : out;
}

/** Cuts an endless sentence at spaces, or anywhere but inside a character when it has none. */
function hardSplit(s: string, size: number): string[] {
  const out: string[] = [];
  let rest = s;
  while (rest.trimEnd().length > size) {
    const space = rest.lastIndexOf(" ", size - 1) + 1;
    let cut = space > size / 2 ? space : size;
    if (/[\uD800-\uDBFF]/.test(rest[cut - 1]!)) cut--;
    out.push(rest.slice(0, cut));
    rest = rest.slice(cut);
  }
  return [...out, rest];
}
