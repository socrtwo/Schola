/**
 * Shows a policy page's text. Policies are written in simple Markdown:
 * "# Heading", "- list item", "1. numbered item", **bold** and *italic*.
 * Everything is rendered as plain React text, never as HTML, so nothing
 * typed into a policy can run in the page.
 */
import { Fragment, type ReactNode } from 'react';
import { safeWebAddress } from '../../../core/site';

/** Complete web addresses as links; the punctuation after one is not part of it. */
function withLinks(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])/).map((part, i) => {
    const url = i % 2 ? safeWebAddress(part) : null;
    return url ? <a key={i} href={url} target="_blank" rel="noopener noreferrer" className="text-blue-800 underline font-semibold break-words">{part}</a> : part;
  });
}

function inline(text: string, links = false): ReactNode[] {
  if (links) return withLinks(text).map((part, i) => (typeof part === 'string' ? <Fragment key={i}>{inline(part)}</Fragment> : part));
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

/** `page`: the text is a page of its own, so headings are real headings and web addresses are links. */
export function PolicyText({ body, className = '', page = false }: { body: string; className?: string; page?: boolean }) {
  const write = (t: string) => inline(t, page);
  return (
    <div className={`${page ? 'space-y-4' : 'space-y-2'} ${className}`}>
      {parseBlocks(body).map((b, i) => {
        switch (b.kind) {
          case 'h': return !page ? <p key={i} className="font-bold">{write(b.text)}</p>
            : b.level === 1 ? <h2 key={i} className="text-2xl font-bold pt-2">{write(b.text)}</h2> : <h3 key={i} className="text-xl font-bold pt-1">{write(b.text)}</h3>;
          case 'ul': return <ul key={i} className="list-disc pl-6 space-y-1">{b.items.map((t, j) => <li key={j}>{write(t)}</li>)}</ul>;
          case 'ol': return <ol key={i} className="list-decimal pl-6 space-y-1">{b.items.map((t, j) => <li key={j}>{write(t)}</li>)}</ol>;
          default: return <p key={i}>{write(b.text).map((n, j) => <Fragment key={j}>{n}</Fragment>)}</p>;
        }
      })}
    </div>
  );
}
