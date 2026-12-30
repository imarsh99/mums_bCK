// Run after the hosted build. Fails it if the files about to go on the internet hold
// anything of hers. The hosted app is an empty shell until someone signs in: it carries
// no data files, and none of her medicine names, people or library pages.
//
// Where private/ is on this machine its own words are searched for. Where it is not
// (a build on the hosting service), there is nothing of hers on the machine to leak.

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildLibrary } from './build-data.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const problems = [];

if (!existsSync(join(dist, 'index.html'))) problems.push('dist/index.html is missing: the build did not run');
if (existsSync(join(dist, 'data'))) problems.push('dist/data exists: data files must never ship with the hosted app');

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const words = new Set();
if (existsSync(join(root, 'private', 'seed.json'))) {
  const seed = JSON.parse(readFileSync(join(root, 'private', 'seed.json'), 'utf8'));
  for (const m of seed.medicines ?? []) words.add(m.name);
  for (const a of seed.appointments ?? []) {
    if (a.note) words.add(a.note);
  }
  const lib = buildLibrary(join(root, 'private', 'library'));
  for (const a of lib.articles) {
    words.add(a.title);
    words.add(a.summary.slice(0, 60));
  }
}

let searched = 0;
if (existsSync(dist)) {
  for (const file of files(dist)) {
    if (!/\.(html|js|css|json|webmanifest|svg|txt|map)$/.test(file)) continue;
    searched += 1;
    const text = readFileSync(file, 'utf8');
    for (const word of words) {
      if (word.length >= 8 && text.includes(word)) problems.push(`${file.slice(root.length + 1)} holds "${word}"`);
    }
  }
}

if (problems.length > 0) {
  console.error(`check-dist: the hosted build must not go out.\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.log(`check-dist: ${searched} files searched for ${words.size} of her words. None found, and no data files.`);
