// Makes the two data files the preview build reads at start up:
//   preview-data/seed.json     whose app it is: people, medicines, appointments, home time zone
//   preview-data/library.json  the research library
//
// The real ones are built from private/, which is never committed. Where private/ is absent
// (a fresh checkout, a test run) the invented ones in sample/ are used instead.
//
// Only the preview build carries these files (vite.config.ts copies them in). The hosted
// build carries no data at all: it reads everything from the family's database after
// sign-in, and scripts/check-dist.mjs fails the build if anything of hers is in it.
//
// A library page is a Markdown file:
//
//   # Title
//   group: Start Here
//   order: 1
//   pinned: yes          (optional: also list it under Start Here)
//   urgent: yes          (optional: a page about getting help straight away)
//   updated: 2026-12-30
//
//   ## Summary
//   ## Key Points
//   ## Detail            (headings inside it start at ###)
//   ## Sources           (one per line:  - Label | https://address)

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SECTIONS = ['Summary', 'Key Points', 'Detail', 'Sources'];

function fail(message) {
  console.error(`build-data: ${message}`);
  process.exit(1);
}

export function parseArticle(text, slug) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  const first = lines.shift() ?? '';
  if (!first.startsWith('# ')) throw new Error(`${slug}: the first line must be "# Title"`);
  const title = first.slice(2).trim();

  const meta = {};
  while (lines.length > 0 && !lines[0].startsWith('## ')) {
    const line = lines.shift().trim();
    if (line === '') continue;
    const m = /^([a-z]+):\s*(.+)$/.exec(line);
    if (!m) throw new Error(`${slug}: "${line}" is not a "name: value" line`);
    meta[m[1]] = m[2].trim();
  }

  const parts = {};
  let current = null;
  for (const line of lines) {
    if (line.startsWith('## ')) {
      current = line.slice(3).trim();
      if (!SECTIONS.includes(current)) throw new Error(`${slug}: "## ${current}" is not one of ${SECTIONS.join(', ')}`);
      if (parts[current]) throw new Error(`${slug}: "## ${current}" appears twice`);
      parts[current] = [];
    } else if (current) {
      parts[current].push(line);
    }
  }
  const body = (name) => (parts[name] ?? []).join('\n').trim();
  const bullets = (name) =>
    body(name)
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.startsWith('- '))
      .map((l) => l.slice(2).trim());

  const order = Number(meta.order);
  if (!meta.group) throw new Error(`${slug}: needs a "group:" line`);
  if (!Number.isFinite(order)) throw new Error(`${slug}: needs an "order:" number`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(meta.updated ?? '')) throw new Error(`${slug}: needs "updated: YYYY-MM-DD"`);
  if (!body('Summary')) throw new Error(`${slug}: the Summary is empty`);
  if (!body('Detail')) throw new Error(`${slug}: the Detail is empty`);

  const sources = bullets('Sources').map((line) => {
    const cut = line.lastIndexOf(' | ');
    if (cut < 0) throw new Error(`${slug}: source "${line}" must be "Label | address"`);
    const label = line.slice(0, cut).trim();
    const url = line.slice(cut + 3).trim();
    if (!/^https?:\/\/\S+$/.test(url)) throw new Error(`${slug}: "${url}" is not a web address`);
    return { label, url };
  });

  return {
    slug,
    title,
    group: meta.group,
    order,
    pinned: meta.pinned === 'yes',
    urgent: meta.urgent === 'yes',
    updated: meta.updated,
    summary: body('Summary'),
    points: bullets('Key Points'),
    detail: body('Detail'),
    sources,
  };
}

export function buildLibrary(dir) {
  const groupsFile = join(dir, 'groups.json');
  if (!existsSync(groupsFile)) throw new Error(`${groupsFile} is missing`);
  const groups = JSON.parse(readFileSync(groupsFile, 'utf8'));
  const articles = readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f) => parseArticle(readFileSync(join(dir, f), 'utf8'), f.replace(/\.md$/, '')));

  const slugs = new Set();
  for (const a of articles) {
    if (!/^[a-z0-9-]+$/.test(a.slug)) throw new Error(`${a.slug}: a file name may hold only a to z, 0 to 9 and hyphens`);
    if (slugs.has(a.slug)) throw new Error(`${a.slug}: two pages share this name`);
    slugs.add(a.slug);
    if (!groups.includes(a.group)) throw new Error(`${a.slug}: group "${a.group}" is not in groups.json`);
  }
  articles.sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group) || a.order - b.order);
  return { groups, articles };
}

function main() {
  const source = existsSync(join(root, 'private', 'seed.json')) ? 'private' : 'sample';
  const out = join(root, 'preview-data');
  mkdirSync(out, { recursive: true });

  const seed = JSON.parse(readFileSync(join(root, source, 'seed.json'), 'utf8'));
  for (const key of ['appName', 'timeZone', 'people', 'medicines', 'appointments']) {
    if (seed[key] === undefined) fail(`${source}/seed.json has no "${key}"`);
  }
  writeFileSync(join(out, 'seed.json'), `${JSON.stringify(seed)}\n`);

  let library;
  try {
    library = buildLibrary(join(root, source, 'library'));
  } catch (err) {
    fail(err instanceof Error ? err.message : String(err));
  }
  writeFileSync(join(out, 'library.json'), `${JSON.stringify(library)}\n`);

  const words = library.articles.reduce((n, a) => n + `${a.summary} ${a.detail}`.split(/\s+/).length, 0);
  console.log(`build-data: ${source}/ gave ${seed.medicines.length} medicines and ${library.articles.length} library pages (about ${words} words).`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
