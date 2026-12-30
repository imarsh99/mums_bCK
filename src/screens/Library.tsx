import { useEffect, useState, type ReactNode } from 'react';
import { inGroup, pinned, searchArticles, useLibrary } from '../lib/library';
import { Inline, Markdown } from '../lib/markdown';
import { formatDay } from '../lib/time';
import type { Article } from '../lib/types';

function firstLine(summary: string): string {
  const first = summary.split(/\n\s*\n/)[0] ?? summary;
  const plain = first.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
  if (plain.length <= 170) return plain;
  const cut = plain.slice(0, 170);
  return `${cut.slice(0, cut.lastIndexOf(' '))}...`;
}

function ArticleRow({ article }: { article: Article }): ReactNode {
  return (
    <li className="border-b border-line">
      <a className="block py-3.5" href={`#read-${article.slug}`}>
        <span className="block text-[1.1rem] leading-snug font-bold text-euc underline decoration-rule underline-offset-4">
          {article.title}
        </span>
        <span className="hint mt-1 block">{firstLine(article.summary)}</span>
      </a>
    </li>
  );
}

function Loading(): ReactNode {
  return <p className="mt-8">Opening the library.</p>;
}

function Failed({ retry }: { retry: () => void }): ReactNode {
  return (
    <div className="notice mt-8">
      <p>The library did not load. Check the internet connection, then try again.</p>
      <button type="button" className="btn btn-line mt-3" onClick={retry}>
        Try Again
      </button>
    </div>
  );
}

export function LibraryScreen(): ReactNode {
  const state = useLibrary();
  const [query, setQuery] = useState('');

  return (
    <>
      <header>
        <h1 className="page-title">Library</h1>
        <p className="hint mt-1">Everything found out so far. Every page starts with the short version.</p>
      </header>

      <div className="mt-4">
        <label className="label" htmlFor="library-search">
          Search The Library
        </label>
        <input
          id="library-search"
          className="field"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="A word or two, such as walking or injection"
          autoComplete="off"
        />
      </div>

      {state.status === 'loading' && <Loading />}
      {state.status === 'error' && <Failed retry={state.retry} />}
      {state.status === 'ready' &&
        (query.trim() !== '' ? (
          <SearchResults articles={state.library.articles} query={query} />
        ) : (
          <>
            <section className="sec" aria-labelledby="lib-start">
              <h2 id="lib-start" className="sec-title">
                Start Here
              </h2>
              <ul className="mt-1">
                {pinned(state.library).map((a) => (
                  <ArticleRow key={a.slug} article={a} />
                ))}
              </ul>
            </section>
            {state.library.groups.map((group) => {
              const articles = inGroup(state.library, group).filter((a) => !a.pinned);
              if (articles.length === 0) return null;
              return (
                <section key={group} className="sec" aria-label={group}>
                  <h2 className="sec-title">{group}</h2>
                  <ul className="mt-1">
                    {articles.map((a) => (
                      <ArticleRow key={a.slug} article={a} />
                    ))}
                  </ul>
                </section>
              );
            })}
          </>
        ))}
    </>
  );
}

function SearchResults({ articles, query }: { articles: readonly Article[]; query: string }): ReactNode {
  const hits = searchArticles(articles, query);
  return (
    <section className="sec" aria-live="polite" aria-label="Search results">
      <h2 className="sec-title">
        {hits.length === 0 ? 'Nothing Found' : `${hits.length} ${hits.length === 1 ? 'Page' : 'Pages'} Found`}
      </h2>
      {hits.length === 0 ? (
        <p className="mt-3">No page holds those words. Try one plain word, such as neck, walking or surgery.</p>
      ) : (
        <ul className="mt-1">
          {hits.map((a) => (
            <ArticleRow key={a.slug} article={a} />
          ))}
        </ul>
      )}
    </section>
  );
}

export function ReadScreen({ slug }: { slug: string }): ReactNode {
  const state = useLibrary();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [slug]);

  const back = (
    <a className="btn btn-quiet -ml-2" href="#library">
      Back To The Library
    </a>
  );

  if (state.status === 'loading') {
    return (
      <>
        {back}
        <Loading />
      </>
    );
  }
  if (state.status === 'error') {
    return (
      <>
        {back}
        <Failed retry={state.retry} />
      </>
    );
  }

  const article = state.library.articles.find((a) => a.slug === slug);
  if (!article) {
    return (
      <>
        {back}
        <h1 className="page-title mt-1">Page Not Found</h1>
        <p className="mt-3">That page is not in the library. It may have been renamed.</p>
      </>
    );
  }

  return (
    <article>
      {back}
      <p className="hint mt-1">{article.group}</p>
      <h1 className="page-title mt-1">{article.title}</h1>
      <p className="hint mt-2">Written {formatDay(article.updated, 'year')}</p>

      <section className={`mt-5 ${article.urgent ? 'urgent' : ''}`} aria-labelledby="read-short">
        <h2 id="read-short" className="sec-title">
          In Short
        </h2>
        <div className="mt-2 text-[1.05rem]">
          <Markdown text={article.summary} />
        </div>
      </section>

      {article.points.length > 0 && (
        <section className="mt-6" aria-labelledby="read-points">
          <h2 id="read-points" className="sec-title">
            Key Points
          </h2>
          <ul className="mt-2 grid max-w-[40rem] list-disc gap-2 pl-5">
            {article.points.map((point) => (
              <li key={point}>
                <Inline text={point} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="sec" aria-label="Full detail">
        <button
          type="button"
          className="btn btn-line w-full"
          aria-expanded={open}
          aria-controls="read-detail"
          onClick={() => setOpen((o) => !o)}
        >
          {open ? 'Hide The Full Detail' : 'Read The Full Detail'}
        </button>
        {open && (
          <div id="read-detail" className="mt-5">
            <Markdown text={article.detail} />
            {article.sources.length > 0 && (
              <div className="prose-app mt-8">
                <h3>Where This Came From</h3>
                <ul>
                  {article.sources.map((s) => (
                    <li key={s.url}>
                      <a className="text-euc underline underline-offset-4 [overflow-wrap:anywhere]" href={s.url} target="_blank" rel="noreferrer">
                        {s.label}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>
    </article>
  );
}
