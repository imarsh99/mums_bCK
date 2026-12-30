import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { parseMarkdown, Markdown } from '../src/lib/markdown';
// The same parser the build uses, so a page that will not build fails here first.
import { parseArticle } from '../scripts/build-data.mjs';

describe('the library reader', () => {
  it('reads headings, paragraphs, lists, tick lists, notes and tables', () => {
    const blocks = parseMarkdown(
      [
        '### A Heading',
        '',
        'A paragraph that',
        'runs over two lines.',
        '',
        '- one',
        '- two',
        '',
        '1. first',
        '2. second',
        '',
        '- [ ] still to do',
        '- [x] done',
        '',
        '> A note.',
        '',
        '| A | B |',
        '|---|---|',
        '| 1 | 2 |',
        '| 3 | 4 |',
      ].join('\n'),
    );
    expect(blocks).toEqual([
      { t: 'h3', text: 'A Heading' },
      { t: 'p', text: 'A paragraph that runs over two lines.' },
      { t: 'ul', items: [{ text: 'one', box: null }, { text: 'two', box: null }] },
      { t: 'ol', items: ['first', 'second'] },
      { t: 'ul', items: [{ text: 'still to do', box: false }, { text: 'done', box: true }] },
      { t: 'note', text: 'A note.' },
      { t: 'table', head: ['A', 'B'], rows: [['1', '2'], ['3', '4']] },
    ]);
  });

  it('draws bold words and links, and nothing as raw markup', () => {
    const { container } = render(<Markdown text={'Call **000** or read [the guide](https://example.org/guide).'} />);
    expect(container.querySelector('strong')?.textContent).toBe('000');
    const link = container.querySelector('a');
    expect(link?.getAttribute('href')).toBe('https://example.org/guide');
    expect(link?.textContent).toBe('the guide');
    expect(container.textContent).toBe('Call 000 or read the guide.');
  });
});

describe('a library page file', () => {
  const page = [
    '# A Title',
    'group: Start Here',
    'order: 2',
    'pinned: yes',
    'updated: 2026-12-30',
    '',
    '## Summary',
    'The short version.',
    '',
    '## Key Points',
    '- One point',
    '- Another',
    '',
    '## Detail',
    '### Inside',
    'The long version.',
    '',
    '## Sources',
    '- A Site | https://example.org/a',
  ].join('\n');

  it('is read into its parts', () => {
    expect(parseArticle(page, 'a-title')).toEqual({
      slug: 'a-title',
      title: 'A Title',
      group: 'Start Here',
      order: 2,
      pinned: true,
      urgent: false,
      updated: '2026-12-30',
      summary: 'The short version.',
      points: ['One point', 'Another'],
      detail: '### Inside\nThe long version.',
      sources: [{ label: 'A Site', url: 'https://example.org/a' }],
    });
  });

  it('is refused when something it needs is missing', () => {
    expect(() => parseArticle(page.replace('group: Start Here\n', ''), 'x')).toThrow(/group/);
    expect(() => parseArticle(page.replace('The short version.', ''), 'x')).toThrow(/Summary is empty/);
    expect(() => parseArticle(page.replace('https://example.org/a', 'example.org'), 'x')).toThrow(/not a web address/);
    expect(() => parseArticle(page.replace('## Detail', '## Details'), 'x')).toThrow(/not one of/);
  });
});
