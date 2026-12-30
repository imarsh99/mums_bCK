import type { Article, Library } from '../src/lib/types';

export function parseArticle(text: string, slug: string): Article;
export function buildLibrary(dir: string): Library;
