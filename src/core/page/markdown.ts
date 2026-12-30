/**
 * The school's texts are written in simple Markdown: "# Heading", "- list
 * item", "1. numbered item", and paragraphs with an empty line between them.
 */
export type TextBlock =
  | { kind: 'h'; level: number; text: string }
  | { kind: 'ul' | 'ol'; items: string[] }
  | { kind: 'p'; text: string };

const joined = (lines: readonly string[]) => lines.join(' ');

/**
 * For print, a line somebody ended on purpose (an address, a list of names)
 * stays a line. Text pasted from an email, cut at every seventy letters or so,
 * is put together again.
 */
function asTyped(lines: readonly string[]): string {
  const wrapped = lines.length > 1 && lines.slice(0, -1).every(l => l.length >= 50 && l.length <= 110) && lines.slice(0, -1).some(l => !/[.!?:]$/.test(l));
  return wrapped ? joined(lines) : lines.join('\n');
}

export function parseBlocks(body: string, opts: { keepLines?: boolean } = {}): TextBlock[] {
  const blocks: TextBlock[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { blocks.push({ kind: 'p', text: (opts.keepLines ? asTyped : joined)(para) }); para = []; } };
  for (const raw of body.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    const ul = /^[-*•]\s+(.*)$/.exec(line);
    const ol = /^\d+[.)]\s+(.*)$/.exec(line);
    if (h) { flush(); blocks.push({ kind: 'h', level: h[1].length, text: h[2] }); continue; }
    if (ul || ol) {
      flush();
      const kind = ul ? 'ul' : 'ol';
      const item = (ul ?? ol)![1];
      const prev = blocks[blocks.length - 1];
      if (prev && prev.kind === kind) prev.items.push(item);
      else blocks.push({ kind, items: [item] });
      continue;
    }
    para.push(line);
  }
  flush();
  return blocks;
}
