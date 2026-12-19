export interface Chunk {
  index: number;
  text: string;
}

/**
 * Splits text into chunks of about `size` characters on paragraph and sentence
 * boundaries, with a little overlap so an answer split across two chunks still matches.
 */
export function chunkText(text: string, size = 800, overlap = 120): Chunk[] {
  const clean = text.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
  if (!clean) return [];

  // Paragraphs first, then sentences for paragraphs that are too long on their own.
  const pieces = clean
    .split(/\n{2,}/)
    .flatMap((p) => (p.length <= size ? [p] : (p.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [p])))
    .flatMap((s) => (s.length <= size ? [s.trim()] : hardSplit(s, size)))
    .filter(Boolean);

  const chunks: Chunk[] = [];
  let current = "";
  for (const piece of pieces) {
    if (current && current.length + piece.length + 1 > size) {
      chunks.push({ index: chunks.length, text: current });
      const tail = current.slice(-overlap);
      current = tail.slice(tail.indexOf(" ") + 1);
    }
    current = current ? `${current} ${piece}` : piece;
  }
  if (current) chunks.push({ index: chunks.length, text: current });
  return chunks;
}

function hardSplit(s: string, size: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < s.length; i += size) out.push(s.slice(i, i + size).trim());
  return out;
}
