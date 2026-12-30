// The browser walk: the hosted build, in a real browser, from sign in to sign out.
//
//   npm run walk
//
// It builds the hosted app against a stand-in for the database that runs on this machine
// (tests/support/supabase-stub.ts, served over real HTTP), opens it in Chrome under the
// same security header the live site sends, and does what a person would do: a wrong
// password, the right one, logging, losing the connection, getting it back, signing out,
// and a login that is not part of the family. Pictures are left in .walk/shots.
//
// Every login and password here is invented and goes nowhere but this machine. Nothing in
// it reaches the real database or the live site.
//
// It needs Node 22.18 or later, which reads the stand-in's TypeScript as it is, and a
// Chrome, Chromium or Edge already on the machine. It looks in the usual places; set
// CHROME to the browser's path if it is somewhere else. It uses ports 4190 and 4191.

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { build } from 'vite';
import { StubSupabase } from '../../tests/support/supabase-stub.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const work = join(root, '.walk');
const dist = join(work, 'dist');
const shots = join(work, 'shots');
const APP_PORT = 4190;
const API_PORT = 4191;
const app = `http://127.0.0.1:${APP_PORT}/`;
const api = `http://127.0.0.1:${API_PORT}`;
const RIGHT = 'three-invented-words';
const MEMBER = 'alex@example.org';
const STRANGER = 'stranger@example.org';

// ----- 1. Build the hosted app, pointed at the stand-in ---------------------------------

const chrome = [
  process.env.CHROME,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find((path) => path && existsSync(path));
if (!chrome) {
  console.error('The walk needs Chrome, Chromium or Edge. None was found: set CHROME to its path.');
  process.exit(2);
}

// A setting already in the environment wins over the one in .env.production, so this
// build talks to the stand-in and to nothing else.
process.env.VITE_SUPABASE_URL = api;
process.env.VITE_SUPABASE_KEY = 'sb_publishable_stub';
mkdirSync(shots, { recursive: true });
await build({ root, logLevel: 'error', build: { outDir: dist, emptyOutDir: true } });

// Belt and braces: the scripts just built must name the stand-in and must not name the
// real database. The security header further down would stop a call to it as well.
const realDatabase = /https:\/\/[a-z0-9]+\.supabase\.co/.exec(readFileSync(join(root, '.env.production'), 'utf8'))?.[0];
const scripts = readdirSync(join(dist, 'assets'))
  .filter((name) => name.endsWith('.js'))
  .map((name) => readFileSync(join(dist, 'assets', name), 'utf8'));
if (!scripts.some((text) => text.includes(api)) || (realDatabase && scripts.some((text) => text.includes(realDatabase)))) {
  console.error('The build for the walk does not point at the stand-in alone. Stopping before anything is opened.');
  process.exit(2);
}

// ----- 2. The stand-in database, over real HTTP -----------------------------------------

const stub = new StubSupabase();
stub.logins = [
  { id: '11111111-1111-4111-8111-111111111111', email: MEMBER, password: RIGHT, member: true },
  { id: '33333333-3333-4333-8333-333333333333', email: STRANGER, password: RIGHT, member: false },
];
stub.household = {
  app_name: 'Example Diary',
  time_zone: 'Australia/Perth',
  people: [
    { id: 'a', label: 'Alex' },
    { id: 'b', label: 'Sam' },
  ],
  helper: 'Jo',
};
stub.libraryGroups = [{ title: 'Start Here', sort_order: 1 }];
stub.libraryArticles = [
  { slug: 'an-example', title: 'An Example Page', group_title: 'Start Here', sort_order: 1, pinned: true, urgent: false, updated: '2026-12-30', summary: 'An invented page.', points: ['One point.'], detail: 'Invented detail.', sources: [] },
];
stub.seed('medicines', { id: 'slow', name: 'Slow Release Example', role: 'regular', shape: 'oblong', tone: 'euc', dose: '', archived: false, sort_order: 1 });
stub.seed('medicines', { id: 'quick', name: 'When Needed Example', role: 'breakthrough', shape: 'round', tone: 'plum', dose: '', archived: false, sort_order: 2 });
stub.seed('appointments', { id: 'ap', title: 'A Specialist', when_text: 'Next month', note: '' });

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS',
};

const apiServer = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    res.end();
    return;
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(name, value);
  try {
    const answer = await stub.fetch(`${stub.url}${req.url}`, { method: req.method, headers, body: body.length > 0 ? body : undefined });
    const out = { ...CORS };
    answer.headers.forEach((value, name) => {
      out[name] = value;
    });
    res.writeHead(answer.status, out);
    res.end(Buffer.from(await answer.arrayBuffer()));
  } catch {
    // The stand-in is "offline": drop the connection, as a dead network would.
    req.socket.destroy();
  }
});

// ----- 3. The app's files, sent with the live site's security header --------------------

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};
const liveHeader = /Content-Security-Policy:\s*(.+)/.exec(readFileSync(join(root, 'public', '_headers'), 'utf8'))?.[1] ?? '';
const header = liveHeader.replace(/https:\/\/[a-z0-9]+\.supabase\.co/, api);

const appServer = createServer((req, res) => {
  let path = normalize(decodeURIComponent((req.url ?? '/').split('?')[0]));
  if (path.endsWith('/')) path += 'index.html';
  const file = join(dist, path);
  if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'content-security-policy': header });
  res.end(readFileSync(file));
});

await new Promise((resolve) => apiServer.listen(API_PORT, '127.0.0.1', resolve));
await new Promise((resolve) => appServer.listen(APP_PORT, '127.0.0.1', resolve));

// ----- 4. The walk ----------------------------------------------------------------------

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
});
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1.5 });

const problems = [];
const results = [];
page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
page.on('console', (m) => {
  const text = m.text();
  if (/Content Security Policy|Refused to/.test(text)) problems.push(`blocked by the security header: ${text.slice(0, 160)}`);
  else if (m.type() === 'error' && !/Failed to load resource|net::ERR/.test(text)) problems.push(`console: ${text.slice(0, 200)}`);
});

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const words = () => page.evaluate(() => document.body.innerText);
const has = async (text, ms = 6000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if ((await words()).includes(text)) return true;
    await wait(150);
  }
  return false;
};
const until = async (test, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await test()) return true;
    await wait(150);
  }
  return false;
};
const press = async (label) => {
  const found = await page.evaluate((wanted) => {
    const el = [...document.querySelectorAll('button, a')].find((b) => (b.getAttribute('aria-label') ?? b.textContent ?? '').trim() === wanted);
    if (el) el.click();
    return Boolean(el);
  }, label);
  if (!found) problems.push(`could not find "${label}"`);
  await wait(250);
};
const fill = async (selector, value) => {
  // Empty the box the way the page itself would hear of it (the keys for "select all"
  // differ between machines), then type as a person does.
  await page.$eval(selector, (el) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(el, '');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.type(selector, value);
  const typed = await page.$eval(selector, (el) => el.value.length);
  if (typed !== value.length) problems.push(`${selector} holds ${typed} characters, not ${value.length}`);
};
const check = (name, ok) => {
  results.push(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) problems.push(`failed: ${name}`);
};
const fits = async (name) => {
  const w = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth }));
  check(`${name} is no wider than its screen`, w.doc <= w.win + 1);
};
const shot = (name) => page.screenshot({ path: join(shots, `${name}.png`) });
const open = async (hash = '') => {
  await page.goto(`${app}${hash ? `#${hash}` : ''}`, { waitUntil: 'networkidle0' });
  await page.reload({ waitUntil: 'networkidle0' });
};

await page.goto(app, { waitUntil: 'networkidle0' });
check('the sign in page draws', await has('Sign In'));
check('nothing is asked of the database before signing in', stub.seen.length === 0);
await fits('the sign in page');
await shot('1-sign-in');

await fill('#signin-email', MEMBER);
await fill('#signin-password', 'not-those-words');
await press('Sign In');
check('a wrong password is refused in plain words', await has('That email or password is not right.'));
await shot('2-wrong-password');

await fill('#signin-password', RIGHT);
await press('Sign In');
check('the right password opens the record', await has('When Needed Example'));
check('the record shows its own name', await has('Example Diary'));
await fits('the Today page');
await shot('3-today');

await press('I took When Needed Example now');
check(
  'a logged dose reaches the database as a dose row',
  await until(() => stub.kept('events').some((e) => e.type === 'dose' && e.medicine_id === 'quick')),
);
const reads = stub.seen.filter((s) => s.path.startsWith('/rest/v1/'));
check("every request to the database carried the login's pass", reads.length > 0 && reads.every((s) => s.signedIn));

await page.reload({ waitUntil: 'networkidle0' });
check('still signed in after the page is closed and opened', (await has('When Needed Example')) && !(await words()).includes('Forgotten the password'));
check('the dose is still there after reopening', await has('Last logged at'));

await open('history');
check('History shows the day', await has('History'));
await open('library');
check('the library is read from the database', await has('An Example Page'));
await open('about');
check('About says who is signed in', await has(`Signed in as ${MEMBER}.`));
check('About says everything is saved', await has("Everything here is saved to the family's record."));
check('the appointment came from the database', await has('A Specialist'));
await fits('the About page');

await open('today');
await has('When Needed Example');
stub.online = false;
await press('Pain 4 out of 10');
check('with the connection gone, the app says the entry is not sent yet', await has('Not Sent Yet', 15000));
check('and nothing reached the database', !stub.rows('events').some((e) => e.type === 'pain'));
await shot('4-not-sent');
stub.online = true;
await press('Try Again Now');
check('with the connection back, the entry is sent', await until(() => stub.kept('events').some((e) => e.type === 'pain' && e.score === 4), 12000));
check('and the notice goes away', await until(async () => !(await words()).includes('Not Sent Yet')));

// The smallest phone, with Larger text.
await page.setViewport({ width: 320, height: 700, deviceScaleFactor: 1.5 });
await open('about');
await press('Larger');
await open('today');
await has('When Needed Example');
await fits('the Today page at 320 wide with Larger text');
await shot('5-today-small-larger');
await open('about');
await has('This Login');
await fits('the About page at 320 wide with Larger text');

await press('Sign Out');
await press('Yes, Sign Out');
check('signing out returns to the sign in page', await has('Forgotten the password?'));
const left = await page.evaluate(() => Object.keys(localStorage));
check(`nothing of the record stays on the device (left: ${left.join(', ') || 'nothing'})`, left.every((k) => k === 'mums-back:device'));
check('what is left holds nothing of the record', !(await page.evaluate(() => JSON.stringify(localStorage))).includes('When Needed Example'));
await fits('the sign in page at 320 wide with Larger text');
await shot('6-sign-in-small-larger');

await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1.5 });
await fill('#signin-email', STRANGER);
await fill('#signin-password', RIGHT);
await press('Sign In');
check('a login that is not in the family is told so', await has('This Login Is Not Linked Yet'));
check('and is shown nothing of the record', !(await words()).includes('When Needed Example'));
await shot('7-not-linked');

await browser.close();
apiServer.close();
appServer.close();

console.log(results.join('\n'));
console.log(problems.length > 0 ? `\nPROBLEMS:\n${problems.join('\n')}` : `\n${results.length} checks, no page errors, nothing blocked. Pictures are in .walk/shots.`);
process.exit(problems.length > 0 ? 1 : 0);
