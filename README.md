# Mum's Back

A private app for one person and her family: a log of pain medicines, a day by day history with a summary for appointments, and a library of the family's research.

It is its own app. It shares nothing with any other site: no pages, no sign in, no database.

## What it does

- **Today.** One press when a medicine is taken. A pain score from 0 to 10. One press when the medicine starts working and one when it wears off. The time each medicine was last logged. A chart of the day. An optional end of day check.
- **History.** Each day in plain sentences with its chart, and a summary of the last 7, 14 or 28 days to take to an appointment.
- **Library.** The research, indexed and searchable. Every page opens on a short version and key points. The full detail and the sources sit underneath, behind one button.
- **About.** The medicine list, appointments, text size, who is logging and the clock.

## Rules that do not change

1. **It records. It never advises.** No screen says when a next dose may be taken, counts down to one, or suggests a dose. Doses are typed by the family exactly as the pharmacy label says.
2. **Nothing of hers is in the code.** Names, medicines, appointments, research and records live in `private/` on the build machine and, once hosted, in the database. `private/` is never committed. The repo holds code and invented samples only.
3. **Readable at eighty.** Body text at least 19px and never lighter than regular weight, press targets at least 48px, a Larger text setting, Title Case for headings and buttons, nothing in capitals. Plain zeros: the page says "call 000".
4. **Australian English.** No exclamation marks and no em dashes in interface copy, comments or commits.
5. **One home time zone.** Every day and clock time is worked out in the zone named in the seed, so an entry lands on the same day whoever is looking.

## Where things are

- `src/lib` the logic, all of it pure and tested: `time.ts` (days and clocks in the home zone), `stats.ts` (how relief is joined to doses, and every sum), `store.ts` (where entries are kept), `describe.ts` (how an entry is worded), `markdown.tsx` (the library's reader), `sample.ts` (invented entries).
- `src/screens` one file for each tab. `src/components` the shared pieces, with the chart of the day in `DayChart.tsx`.
- `scripts/build-data.mjs` makes `public/data/seed.json` and `public/data/library.json` from `private/`, or from `sample/` when `private/` is absent.
- `sample/` an invented seed and two invented library pages, for tests and for a fresh checkout.
- `tests/` the tests. `docs/decisions.md` the decision log.

A library page is one Markdown file. Its format is at the top of `scripts/build-data.mjs`. To add research, add a file to `private/library/` and name its group in `private/library/groups.json`.

## Commands

- `npm ci` install exactly what `package-lock.json` records
- `npm test` run every test
- `npm run typecheck` check the types
- `npm run dev` build the data files and run the app on this machine
- `npm run build` the build for hosting
- `npm run build:preview` the build for a private preview, which saves on the device and starts with invented sample entries

## Where it stands

The first build saves entries on the device it is opened on. Hosting, a login for each person and a shared database come next: `src/lib/store.ts` is the only file that has to learn about them.
