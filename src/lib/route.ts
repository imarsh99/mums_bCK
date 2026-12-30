// Which screen is showing, kept in the address as a plain name after the #.

import { useCallback, useEffect, useState } from 'react';

export type Route =
  | { name: 'today' }
  | { name: 'history' }
  | { name: 'day'; day: string }
  | { name: 'summary' }
  | { name: 'library' }
  | { name: 'read'; slug: string }
  | { name: 'about' };

const DAY = /^day-(\d{4}-\d{2}-\d{2})$/;
const READ = /^read-([a-z0-9-]+)$/;

export function parseHash(hash: string): Route {
  const name = hash.replace(/^#/, '');
  if (name === 'history') return { name: 'history' };
  if (name === 'summary') return { name: 'summary' };
  if (name === 'library') return { name: 'library' };
  if (name === 'about') return { name: 'about' };
  const day = DAY.exec(name);
  if (day?.[1]) return { name: 'day', day: day[1] };
  const read = READ.exec(name);
  if (read?.[1]) return { name: 'read', slug: read[1] };
  return { name: 'today' };
}

export function toHash(route: Route): string {
  switch (route.name) {
    case 'day':
      return `day-${route.day}`;
    case 'read':
      return `read-${route.slug}`;
    default:
      return route.name;
  }
}

/** The four tabs, and which one a screen belongs under. */
export type Tab = 'today' | 'history' | 'library' | 'about';

export function tabOf(route: Route): Tab {
  switch (route.name) {
    case 'history':
    case 'day':
    case 'summary':
      return 'history';
    case 'library':
    case 'read':
      return 'library';
    case 'about':
      return 'about';
    default:
      return 'today';
  }
}

export function useRoute(): [Route, (route: Route) => void] {
  const [route, setRoute] = useState<Route>(() => parseHash(window.location.hash));

  useEffect(() => {
    const onChange = (): void => {
      setRoute(parseHash(window.location.hash));
      try {
        window.scrollTo(0, 0);
      } catch {
        // Nothing to scroll.
      }
    };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const go = useCallback((next: Route): void => {
    const hash = toHash(next);
    if (window.location.hash.replace(/^#/, '') === hash) return;
    window.location.hash = hash;
  }, []);

  return [route, go];
}
