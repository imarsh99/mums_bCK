// A small reader for the library's own writing: headings, paragraphs, lists,
// tick lists, tables, notes, bold and links. Nothing else is needed, so nothing else is here.

import type { ReactNode } from 'react';

export type Block =
  | { t: 'h3' | 'h4'; text: string }
  | { t: 'p'; text: string }
  | { t: 'ul'; items: { text: string; box: boolean | null }[] }
  | { t: 'ol'; items: string[] }
  | { t: 'note'; text: string }
  | { t: 'table'; head: string[]; rows: string[][] };

function cells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function isDivider(row: string[]): boolean {
  return row.length > 0 && row.every((c) => /^:?-{2,}:?$/.test(c));
}

export function parseMarkdown(md: string): Block[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = (): void => {
    if (para.length > 0) {
      blocks.push({ t: 'p', text: para.join(' ') });
      para = [];
    }
  };

  let i = 0;
  while (i < lines.length) {
    const line = (lines[i] ?? '').trimEnd();
    if (line.trim() === '') {
      flush();
      i += 1;
    } else if (line.startsWith('#### ')) {
      flush();
      blocks.push({ t: 'h4', text: line.slice(5).trim() });
      i += 1;
    } else if (line.startsWith('### ')) {
      flush();
      blocks.push({ t: 'h3', text: line.slice(4).trim() });
      i += 1;
    } else if (line.startsWith('|')) {
      flush();
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
        rows.push(cells(lines[i] ?? ''));
        i += 1;
      }
      const head = rows[0] ?? [];
      const body = rows.slice(1).filter((r) => !isDivider(r));
      blocks.push({ t: 'table', head, rows: body });
    } else if (/^- /.test(line)) {
      flush();
      const items: { text: string; box: boolean | null }[] = [];
      while (i < lines.length && /^- /.test(lines[i] ?? '')) {
        const text = (lines[i] ?? '').slice(2).trim();
        const box = /^\[( |x|X)\] /.exec(text);
        if (box) items.push({ text: text.slice(4).trim(), box: box[1] !== ' ' });
        else items.push({ text, box: null });
        i += 1;
      }
      blocks.push({ t: 'ul', items });
    } else if (/^\d+\. /.test(line)) {
      flush();
      const items: string[] = [];
      while (i < lines.length && /^\d+\. /.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^\d+\. /, '').trim());
        i += 1;
      }
      blocks.push({ t: 'ol', items });
    } else if (line.startsWith('> ')) {
      flush();
      const parts: string[] = [];
      while (i < lines.length && (lines[i] ?? '').startsWith('> ')) {
        parts.push((lines[i] ?? '').slice(2).trim());
        i += 1;
      }
      blocks.push({ t: 'note', text: parts.join(' ') });
    } else {
      para.push(line.trim());
      i += 1;
    }
  }
  flush();
  return blocks;
}

const INLINE = /(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;

/** A line of text with its bold words and links drawn. */
export function Inline({ text }: { text: string }): ReactNode {
  const parts = text.split(INLINE).filter((p) => p !== '');
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return <strong key={i}>{part.slice(2, -2)}</strong>;
        }
        const link = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/.exec(part);
        if (link) {
          return (
            <a key={i} href={link[2]} target="_blank" rel="noreferrer" className="text-euc underline underline-offset-4">
              {link[1]}
            </a>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

export function Markdown({ text }: { text: string }): ReactNode {
  const blocks = parseMarkdown(text);
  return (
    <div className="prose-app">
      {blocks.map((b, i) => {
        switch (b.t) {
          case 'h3':
            return <h3 key={i}>{b.text}</h3>;
          case 'h4':
            return <h4 key={i}>{b.text}</h4>;
          case 'p':
            return (
              <p key={i}>
                <Inline text={b.text} />
              </p>
            );
          case 'ul':
            return (
              <ul key={i} className={b.items.some((it) => it.box !== null) ? 'ticks' : undefined}>
                {b.items.map((it, j) => (
                  <li key={j}>
                    {it.box !== null && <span className="tick" aria-hidden="true" data-done={it.box} />}
                    <span>
                      <Inline text={it.text} />
                    </span>
                  </li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={i}>
                {b.items.map((it, j) => (
                  <li key={j}>
                    <Inline text={it} />
                  </li>
                ))}
              </ol>
            );
          case 'note':
            return (
              <p key={i} className="note">
                <Inline text={b.text} />
              </p>
            );
          case 'table':
            return (
              <div key={i} className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      {b.head.map((h, j) => (
                        <th key={j} scope="col">
                          <Inline text={h} />
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {b.rows.map((row, j) => (
                      <tr key={j}>
                        {row.map((c, k) => (
                          <td key={k} data-label={(b.head[k] ?? '').replace(/\*\*/g, '')}>
                            <Inline text={c} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}
