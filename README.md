# Mum's Back

A private app for one person and her family: a log of pain medicines, a day by day history with a summary for appointments, and a library of the family's research.

It is its own app. It shares nothing with any other site: no pages, no sign in, no database.

- The app: https://mums-back.netlify.app
- The code: this repo. The database: a Supabase project of its own, `mums_bCK`, in Sydney.

## What it does

- **Today.** One press when a medicine is taken. A pain score from 0 to 10. One press when the medicine starts working and one when it wears off. The time each medicine was last logged. A chart of the day. An optional end of day check.
- **History.** Each day in plain sentences with its chart, and a summary of the last 7, 14 or 28 days to take to an appointment.
- **Library.** The research, indexed and searchable. Every page opens on a short version and key points. The full detail and the sources sit underneath, behind one button.
- **About.** The medicine list, appointments, text size, who is logging, the clock, and the login.

Everyone in the family signs in with a login of their own and sees the same record. An entry logged on one phone shows on the others within a minute.

## Rules that do not change

1. **It records. It never advises.** No screen says when a next dose may be taken, counts down to one, or suggests a dose. Doses are typed by the family exactly as the pharmacy label says.
2. **Nothing of hers is in the code, or in the files the website serves.** Names, medicines, appointments, research and records live in the database, behind a login. The repo holds code and invented samples only. The hosted build is an empty shell until someone signs in, and `scripts/check-dist.mjs` fails the build if it finds otherwise.
3. **Only the family can read or write the record.** Every table has row level security on, and a login reads or writes only if it is a member. `docs/security.md` says how, and `tests/db.test.ts` holds the database to it.
4. **It never says an entry is saved until the record has it.** A change that has not reached the record waits on the device and the app says so.
5. **Readable at eighty.** Body text at least 19px and never lighter than regular weight, press targets at least 48px, a Larger text setting, Title Case for headings and buttons, nothing in capitals. Plain zeros: the page says "call 000".
6. **Australian English.** No exclamation marks and no em dashes in interface copy, comments or commits.
7. **One home time zone.** Every day and clock time is worked out in the record's home zone, so an entry lands on the same day whoever is looking.

## How it is built

React, Vite, TypeScript (strict) and Tailwind, with Supabase for the login and the database and Netlify for the website.

- `src/lib` the logic, all of it tested: `time.ts` (days and clocks in the home zone), `stats.ts` (how relief is joined to doses, and every sum), `store.ts` (what the screens read and write), `sync.ts` (keeps a device in step with the record), `changes.ts` (one change, in the app's own shapes), `describe.ts` (how an entry is worded), `markdown.tsx` (the library's reader).
- `src/screens` one file for each tab. `src/components` the shared pieces, with the chart of the day in `DayChart.tsx`.
- `src/hosted` everything about being hosted: `Hosted.tsx` (who is signed in, and opening the record), `screens.tsx` (sign in and the ways opening can fail), `service.ts` (what the app needs from wherever the record is kept), `supabase.ts` (the real thing), `rows.ts` (the wording of every database column), `fake.ts` (an in-memory stand-in for tests), `stage.tsx` (the stand-in on screen, for looking at signed-in pages without a login).
- `supabase/migrations` the database, as it was applied. Each file is byte for byte what the database recorded.
- `scripts/` `load-library.mjs` (puts research into the database), `check-dist.mjs` (the leak check on the hosted build), `build-data.mjs` and `preview-data-plugin.mjs` (the preview's data files), `walk/walk.mjs` (the browser walk).
- `sample/` an invented seed and two invented library pages. `docs/` the decision log, the security notes and the backlog.
- `tests/` the tests. Three of them stand in for the database at different depths: `db.test.ts` runs the migrations on a real Postgres in memory, `hosted-supabase.test.tsx` runs the app through the real client library against `support/supabase-stub.ts`, and `live-api.test.ts` (run by hand) sends the app's requests to the real database as a visitor. The browser walk goes one further: the hosted build itself, in a real browser, against the same stand-in over real HTTP.

### Two builds

- **The hosted build**, `npm run build`. Asks for a login, then reads everything from the database. It carries no data.
- **The preview build**, `npm run build:preview`. Saves on the device and starts with invented entries. It reads its two data files from `private/` if that folder is on the machine, and from `sample/` if not. Add `?stage=ready` (or `signin`, `notlinked`, `cannot`, `unsent`, `refused`) to its address to see the hosted screens against the invented stand-in.

## Commands

- `npm ci` install exactly what `package-lock.json` records
- `npm test` run every test, the database's rules included
- `npm run typecheck` check the types
- `npm run dev` run the preview on this machine
- `npm run build` the hosted build, with its leak check
- `npm run build:preview` the preview build
- `npm run walk` the browser walk: the hosted build in a real browser, from sign in to sign out, against a stand-in for the database on this machine. It needs Chrome, Chromium or Edge, and leaves its pictures in `.walk/shots`

## Adding research

A library page is one Markdown file. Its format is at the top of `scripts/build-data.mjs`. The pages are kept outside the repo, in `private/library/`, with their groups named in `private/library/groups.json`.

To put pages into the database, follow the three steps at the top of `scripts/load-library.mjs`. The pages never pass through anyone's hands, and the last step proves that what is in the database is exactly what was written. The app shows new pages within ten minutes, with no new build.

## Adding a login

Logins are made in the Supabase dashboard, by its owner: Authentication, Users, Add User, with Auto Confirm User ticked. Whoever makes the login sets its password. `docs/security.md` says how a login becomes a member of the family, and how to close that door once everyone is in.
