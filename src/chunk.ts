export interface Chunk {
  index: number;
  text: string;
}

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
    if (current) chunks.push({ index: chunks.length, text: current });
    current = "";
  };

  for (const paragraph of clean.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)) {
    if (paragraph.length <= size) {
      if (current && current.length + paragraph.length + 1 > size) flush();
      current = current ? `${current} ${paragraph}` : paragraph;
      continue;
    }
    // Too long on its own: split it into sentences, and any endless sentence into pieces.
    const sentences = (paragraph.match(/[^.!?]+(?:[.!?]+["')\]]*(?:\s+|$)|[.!?]+(?=\S)|$)/g) ?? [paragraph])
      .map((s) => s.trim())
      .flatMap((s) => (s.length <= size ? [s] : hardSplit(s, size)))
      .filter(Boolean);
    let last = "";
    for (const sentence of sentences) {
      if (current && current.length + sentence.length + 1 > size) {
        flush();
        if (last && last.length <= overlap && last.length + sentence.length + 1 <= size + overlap) current = last;
      }
      current = current ? `${current} ${sentence}` : sentence;
      last = sentence;
    }
  }
  flush();
  return chunks;
}

function hardSplit(s: string, size: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.length; i += size) out.push(s.slice(i, i + size).trim());
  return out;
}
