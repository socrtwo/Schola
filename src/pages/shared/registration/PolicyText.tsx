/**
 * Shows a policy page's text. Policies are written in simple Markdown:
 * "# Heading", "- list item", "1. numbered item", **bold** and *italic*.
 * Everything is rendered as plain React text, never as HTML, so nothing
 * typed into a policy can run in the page.
 */
import { Fragment, type ReactNode } from 'react';

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g;
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const token = m[0];
    out.push(token.startsWith('**')
      ? <strong key={i++}>{token.slice(2, -2)}</strong>
      : <em key={i++}>{token.slice(1, -1)}</em>);
    last = m.index! + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

type Block =
  | { kind: 'h'; level: number; text: string }
  | { kind: 'ul' | 'ol'; items: string[] }
  | { kind: 'p'; text: string };

export function parseBlocks(body: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) { blocks.push({ kind: 'p', text: para.join(' ') }); para = []; } };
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

export function PolicyText({ body, className = '' }: { body: string; className?: string }) {
  return (
    <div className={`space-y-2 ${className}`}>
      {parseBlocks(body).map((b, i) => {
        switch (b.kind) {
          case 'h': return <p key={i} className="font-bold">{inline(b.text)}</p>;
          case 'ul': return <ul key={i} className="list-disc pl-6 space-y-1">{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ul>;
          case 'ol': return <ol key={i} className="list-decimal pl-6 space-y-1">{b.items.map((t, j) => <li key={j}>{inline(t)}</li>)}</ol>;
          default: return <p key={i}>{inline(b.text).map((n, j) => <Fragment key={j}>{n}</Fragment>)}</p>;
        }
      })}
    </div>
  );
}
