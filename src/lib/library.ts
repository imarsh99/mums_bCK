// The research library: read once from the data file beside the app, then kept in memory.

import { useCallback, useEffect, useState } from 'react';
import type { Article, Library } from './types';

let loading: Promise<Library> | null = null;

export function loadLibrary(): Promise<Library> {
  if (!loading) {
    loading = fetch('./data/library.json')
      .then((res) => {
        if (!res.ok) throw new Error(`The library did not load (${res.status}).`);
        return res.json() as Promise<Library>;
      })
      .catch((err: unknown) => {
        loading = null;
        throw err;
      });
  }
  return loading;
}

/** For tests: forget what was loaded. */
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
