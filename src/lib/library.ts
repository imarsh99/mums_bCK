// The research library, kept in memory once read.
// The preview reads it from the data file beside the app. The hosted app reads it from
// the family's database after sign-in, and is given its source by setLibrarySource.

import { useCallback, useEffect, useState } from 'react';
import type { Article, Library } from './types';

type LibrarySource = () => Promise<Library>;

async function fromFile(): Promise<Library> {
  const res = await fetch('./data/library.json');
  if (!res.ok) throw new Error(`The library did not load (${res.status}).`);
  return (await res.json()) as Library;
}

let source: LibrarySource = fromFile;
/** How long a copy in memory is used before the source is asked again. Null means for good. */
let freshForMs: number | null = null;
let loading: Promise<Library> | null = null;
let loadedAt = 0;

export function loadLibrary(): Promise<Library> {
  if (loading && freshForMs !== null && Date.now() - loadedAt > freshForMs) loading = null;
  if (!loading) {
    loadedAt = Date.now();
    loading = source().catch((err: unknown) => {
      loading = null;
      throw err;
    });
  }
  return loading;
}

/** Says where the library is read from. Handing in null goes back to the data file. */
export function setLibrarySource(next: LibrarySource | null, opts: { freshForMs?: number } = {}): void {
  source = next ?? fromFile;
  freshForMs = next ? (opts.freshForMs ?? null) : null;
  loading = null;
}

/** Forgets what was loaded, so the next reader asks the source again. */
export function forgetLibrary(): void {
  loading = null;
}

export type LibraryState =
  | { status: 'loading' }
  | { status: 'error'; retry: () => void }
  | { status: 'ready'; library: Library };

export function useLibrary(): LibraryState {
  const [library, setLibrary] = useState<Library | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    setFailed(false);
    loadLibrary()
      .then((lib) => {
        if (live) setLibrary(lib);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  if (library) return { status: 'ready', library };
  if (failed) return { status: 'error', retry };
  return { status: 'loading' };
}

function haystack(a: Article): string {
  return `${a.title}\n${a.summary}\n${a.points.join('\n')}\n${a.detail}`.toLowerCase();
}

/** Articles that hold every word typed, with matches in the title first. */
export function searchArticles(articles: readonly Article[], query: string): Article[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const hits = articles.filter((a) => {
    const text = haystack(a);
    return words.every((w) => text.includes(w));
  });
  const inTitle = (a: Article): boolean => words.every((w) => a.title.toLowerCase().includes(w));
  return [...hits].sort((a, b) => Number(inTitle(b)) - Number(inTitle(a)));
}

export function pinned(library: Library): Article[] {
  return library.articles.filter((a) => a.pinned).sort((a, b) => a.order - b.order);
}

export function inGroup(library: Library, group: string): Article[] {
  return library.articles.filter((a) => a.group === group).sort((a, b) => a.order - b.order);
}
