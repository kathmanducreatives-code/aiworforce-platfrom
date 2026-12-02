// Renders the safe Markdown subset (lib/miniMarkdown.ts) as React elements — no HTML injection.
// Typography comes from the surrounding `.ag-prose` (styles/agentory-chat.css).
import { Fragment } from 'react';
import { looksLikeMarkdown, parseMarkdown, type Inline } from '@/lib/miniMarkdown';

const runs = (xs: Inline[]) => xs.map((x, i) => {
  if (x.code) return <code key={i}>{x.text}</code>;
  if (x.href) return <a key={i} href={x.href} target="_blank" rel="noopener noreferrer">{x.text}</a>;
  if (x.bold) return <strong key={i} className="font-semibold text-foreground">{x.text}</strong>;
  if (x.italic) return <em key={i} className="italic">{x.text}</em>;
  return <Fragment key={i}>{x.text}</Fragment>;
});

export default function MarkdownText({ text }: { text: string }) {
  if (!looksLikeMarkdown(text)) return <p className="whitespace-pre-wrap">{text}</p>;
  return (
    <div className="whitespace-normal" data-testid="markdown-text">
      {parseMarkdown(text).map((b, i) => {
        if (b.type === 'h') {
          const cls = b.level === 3 ? 'text-[15.5px] font-semibold' : 'text-[18px] font-semibold';
          return <p key={i} role="heading" aria-level={b.level} className={cls}>{runs(b.inline)}</p>;
        }
        if (b.type === 'table') {
          return (
            <div key={i} className="ag-table-wrap overflow-x-auto" data-testid="markdown-table">
              <table className="w-full border-collapse">
                <thead><tr>{b.header.map((h, j) => <th key={j} scope="col">{runs(h)}</th>)}</tr></thead>
                <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{runs(c)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          );
        }
        if (b.type === 'ul') return <ul key={i} className="list-disc pl-5">{b.items.map((it, j) => <li key={j}>{runs(it)}</li>)}</ul>;
        if (b.type === 'ol') return <ol key={i} className="list-decimal pl-5">{b.items.map((it, j) => <li key={j}>{runs(it)}</li>)}</ol>;
        if (b.type === 'hr') return <hr key={i} />;
        if (b.type === 'code') return <pre key={i} data-lang={b.lang ?? undefined}><code>{b.text}</code></pre>;
        return <p key={i}>{runs(b.inline)}</p>;
      })}
    </div>
  );
}
