# CLAUDE.md, Mum's Back

A private app for Ian's mum and her family: a log of pain medicines, a history with a summary for appointments, and a library of the family's research. Live at https://mums-back.netlify.app. Owner: Ian. Read `README.md` first, then `docs/security.md`, `docs/decisions.md` and `docs/backlog.md`. This file is the standing rules for every session in this repo.

It is its own app. It has nothing to do with the Dune Hub or the family paper, and must never be built into, linked to or styled after either.

## Where things are

- Code: GitHub `imarsh99/mums_bCK`. Production is the `main` branch.
- Database and logins: Supabase project `mums_bCK`, ref `ntlusgzhcxzvvpyvrzul`, Sydney, in the Dune Capital organisation.
- Website: Netlify project `mums-back` (id `6f6a3355-c4c5-4818-af0e-afe54a0b1d37`), team `imarsh99`. It is not linked to GitHub, so pushing does not deploy (see Deploying).
- Her research pages and first seed: `private/`, never committed. If `private/` is not on the machine, the library's pages are still in the database, in `public.library_articles`.

## Non-negotiables

1. It records and never advises. No screen says when a next dose may be taken, counts down to one, or suggests a dose. A test holds this.
2. Nothing of hers goes in the repo or in the files the website serves: no medicine names, no people, no research, no records. `npm run build` ends with a check that fails if the hosted build holds any of it. Never weaken that check to make a build pass.
3. Row level security default deny on every table. Never loosen a policy or a grant to make a feature work; fix the query instead. `tests/db.test.ts` must pass.
4. Schema changes only as files in `supabase/migrations`, applied to the project and then checked to be byte for byte what the database recorded (compare the file's MD5 with `md5(array_to_string(statements, E'\n'))` in `supabase_migrations.schema_migrations`), with the file named for the recorded version.
5. Never set, type, ask for or store a password. Logins are made by Ian in the Supabase dashboard.
6. The app never says an entry is saved until the record has taken it.
7. Readable at eighty: body text at least 19px and never lighter than regular weight, press targets at least 48px, Title Case for headings and buttons, nothing in capitals, plain zeros.
8. Australian English in all copy, comments and commits. No exclamation marks. No em dashes.
9. TypeScript strict, no `any`. No new dependency without a reason written in `docs/decisions.md`.

## Working style (Ian's rules)

- Ian does not use the terminal. Run every command yourself. Hand him plain web addresses when he has to do something in a dashboard, and say exactly which buttons.
- Look things up before asking him. The answers are in this repo, in the project's docs, or in his connected Supabase, Netlify and GitHub.
- Finish and check a job in full before reporting it done, and say exactly what was checked and what was not.
- Small, surgical changes. One thing at a time.
- Work on a branch. Commit and push at the end of every task. `main` is what is live, so merge to `main` only when the change is ready to go to his mum.
- A confirmation that Supabase asks of the account owner (a new project's cost, a destructive statement) cannot be shown in the Claude chat. Do not work around it. Ask Ian to do that one step in the dashboard, or leave the thing in a safe state and tell him.

## Commands

- `npm ci`, `npm test`, `npm run typecheck`
- `npm run build` the hosted build, with its leak check
- `npm run build:preview` the preview build, which also shows the hosted screens against an invented stand-in at `?stage=ready`, `signin`, `notlinked`, `cannot`, `unsent` and `refused`
- `VITE_LIVE=1 VITE_SUPABASE_URL=... VITE_SUPABASE_KEY=... npx vitest run tests/live-api.test.ts` sends every request the app can make to the real database as a visitor, and passes only if each is understood and refused. Run it after any change to `src/hosted/supabase.ts`, `src/hosted/rows.ts` or a migration.
- `npm run walk` the browser walk: builds the hosted app against a stand-in for the database on this machine and takes it through sign in, logging, a lost connection and sign out in a real browser, under the site's own security header. It touches neither the real database nor the live site. Run it after any change to `src/hosted`, `src/lib/sync.ts`, `src/lib/store.ts` or `public/_headers`, and before every deploy. Look at the pictures it leaves in `.walk/shots`.

## Deploying

Netlify builds the site itself from the files it is sent. The Netlify connector's deploy command sends every file in the folder it is run from, ignored files included. **Never run it in the working folder: it would send `private/` to Netlify.**

1. On `main`, with everything committed and pushed: `npm ci && npm test && npm run walk && npm run build`.
2. Lay out the committed files, and nothing else, in an empty folder: `git archive main | tar -x -C <empty folder>`. Check it holds no `private`, `preview-data` or `dist`.
3. Ask the Netlify connector for its deploy command (operation `deploy-site`, with the project's id) and run that command from inside the clean folder.
4. Check the live site: `curl -I https://mums-back.netlify.app` carries the `Content-Security-Policy` header from `public/_headers`, the script and style files it names have the same MD5 as the ones in the local `dist/assets`, and `/data/seed.json` answers 404.

## Adding research

Write or change pages in `private/library/` in the format at the top of `scripts/build-data.mjs`, then follow the three steps at the top of `scripts/load-library.mjs`. If `private/` is not on the machine, write the page straight into `public.library_articles` as the owner and read it back to check it. The app shows it within ten minutes.

## Definition of done

Tests pass, types check, the hosted build passes its leak check, the walk passes when anything it covers was touched, every changed screen has been looked at on a phone width and at 320px with Larger text, and the docs say what changed. What is found and not fixed goes in `docs/backlog.md`.
