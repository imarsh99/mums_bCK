# Security

What protects the family's record, and what was checked. Written on 30 December 2026. Sections 6 and 7 were brought up to date on 31 December 2026, after the second deploy.

## 1. Where things are

| What | Where | Who can reach it |
|---|---|---|
| The app's code | This repo, and the files at https://mums-back.netlify.app | Anyone. It holds nothing of hers. |
| Her medicines, entries, appointments and the research library | The Supabase project `mums_bCK` (ref `ntlusgzhcxzvvpyvrzul`), in Sydney | A signed-in member of the family, and the project's owner. |
| The library's source pages and the first seed | `private/` on the build machine, never committed | Whoever has that machine. |
| A copy of the record, for opening quickly and working offline | The browser's storage on each device that has signed in | Whoever holds the device. Signing out removes it. |

The website is an empty shell until someone signs in. `scripts/check-dist.mjs` runs after every hosted build and fails it if the files hold a data file or any of her medicine names or library pages.

## 2. The two keys in the repo

`.env.production` holds the project's address and its publishable key. Both are public by design: every browser that opens the app is sent them, and on their own they open nothing. What a login may read is decided by the database, in section 3.

No secret key is in the repo, in the hosting service, or anywhere in the app. Nothing in the app needs one.

## 3. Who can read and write

Every table in `public` has row level security on. The rule is the same everywhere: a row is read or written only by a login that is in `public.members`.

- **Someone who is not signed in** is refused every table outright. The table privileges are revoked from the `anon` role, so this does not rest on a policy.
- **A signed-in login that is not a member** sees no rows in any table and cannot write one.
- **A member** can read everything, and can add and change medicines, entries, daily checks and appointments. A member cannot delete anything, and cannot write to `members`, `household` or the library. A removed entry is marked as removed, never deleted, so every device learns of it and an undo can bring it back.
- **The library and the household's settings** are written only by the project's owner.

The server stamps every row with its own time and the login that changed it. A device cannot set either.

## 4. How a login becomes a member

Logins are made by the project's owner in the Supabase dashboard, which confirms the email as it makes them. Whoever makes a login sets its password. The app and its builder never see or set a password.

While enrolment is open, a login whose email is confirmed joins the family automatically, up to a limit of four members. A login whose email is not confirmed does not join. This rests on two of the project's sign-in settings, both read from the project on 30 December 2026:

- an email has to be confirmed before a login counts (`mailer_autoconfirm` is false), and
- email is the only way to sign in (no phone, no anonymous sign-in, no outside providers).

With those settings, the only people who can end up with a confirmed login are the ones the owner makes in the dashboard. A stranger who signs themselves up is left unconfirmed, is not a member, and sees nothing.

**Once the family is in, close enrolment.** Then nobody joins without a deliberate change, whatever the sign-in settings are later:

```sql
update app_private.enrolment set open = false where id;
```

To add someone after that, make their login in the dashboard and add them by hand:

```sql
insert into public.members (user_id) select id from auth.users where email = 'their@address';
```

To take someone out, delete their row from `public.members`. They lose the record at once, on every device, and the app tells them their login is not linked.

## 5. The website

Every file is sent with the headers in `public/_headers`. The page may load only its own files and may talk only to the family's database. It cannot be put in a frame, it asks search engines not to list it, and it sends no referrer when a library source is opened. The typeface is served with the app, so opening it reports nothing to a font service.

## 6. What was checked, and how

- **The database's rules** are tested in `tests/db.test.ts`, which applies the migration files to a real Postgres held in memory and tries each thing above as a visitor, a stranger, a member and the sign-in service.
- **The same rules on the live project** were tried on 30 December 2026, straight after the migration, by one statement that made two throwaway logins, ran 48 checks as a visitor, a stranger and a member, and then failed on purpose so that none of it was kept. 47 answers matched the list in section 3. The 48th, acting as Supabase's own sign-in service, could not be run there (section 7).
- **Through the API as a visitor**, each of the eight tables answered 401.
- **The migration files** are byte for byte what the database recorded: their MD5s match the ones in `supabase_migrations.schema_migrations`.
- **The library** was loaded by `scripts/load-library.mjs`, and a fingerprint of the 26 pages in the tables matched the fingerprint of the pages on disk.
- **Every request the app can make** was sent to the live database as a visitor by `tests/live-api.test.ts`: 18 requests across all eight tables. Each was understood (the tables and columns exist) and refused (401). A request for a column or a table that does not exist was confirmed to answer differently, so the check can tell.
- **The hosted build under its own headers** was opened in a browser: the sign-in page drew, it asked for nothing outside its own address, it could reach the database, and it was refused anywhere else. The signed-in screens were walked under the same headers against the stand-in, and nothing was blocked.
- **The whole path in a real browser.** `npm run walk` builds the hosted app against the stand-in, served over real HTTP, and takes it through in Chrome under the headers in section 5: the sign-in page, a wrong password, the right one, a dose and a pain score reaching the database with the login's pass on every request, staying signed in when the page is reopened, the library and the appointment read from the database, a lost connection (the entry waits and the app says so) and its return (the entry is sent), signing out (nothing of the record is left on the device), and a login that is not family (told so, and shown nothing). 29 checks, at phone width and at 320 wide with Larger text, with no page errors and nothing blocked. It was run on the source that is live.
- **The live site** was checked after each of its two deploys on 30 December 2026: it sends the headers in section 5, its script and style files are byte for byte the ones that were checked here (their MD5s match), none of her medicine names or library words is in them, and the addresses of the data files, the headers file, the source and the private folder all answer 404. It was opened in a browser and drew the sign-in page, asked for nothing outside its own address, could reach the database, and was refused anywhere else. What is live is the build of commit `d2da560`. The commits after it on `main` added the walk and notes and changed no file the site serves: their build's script and style files have the same MD5s as the live ones.

## 7. What was not checked

- **A real sign-in on the live project.** It needs a password, and passwords are set and typed only by the family. The nearest thing was done: `tests/hosted-supabase.test.tsx` runs the app through the real client library, with only the far end stood in for, and covers a wrong password, a right one, staying signed in, reading and writing every kind of entry, signing out, and what happens when the hourly pass cannot be renewed.
- **The enrolment trigger as fired by Supabase's own sign-in service.** It is tested with a stand-in for that role, and on the live project as the owner. The first real login made in the dashboard is the first live proof. If it misses, nothing is lost: the login is made all the same, the app tells its owner it is not linked, and the owner adds it by hand (section 4).
- **Safari on a real iPhone or iPad.** Every screen was looked at in Chrome at phone and tablet widths. Her own phone is the first real one.

## 8. The hourly pass

A login lasts until someone signs out. The pass it carries to the database lasts an hour and is renewed over the internet by the client library. Three rules keep that from ever looking like a sign out, or from losing an entry:

- A device that has signed in before opens what it kept at once, without waiting on the internet, and checks with the record behind the scenes.
- A request is never sent without a pass. If the pass could not be renewed for want of a connection, the app treats that as being offline and tries again.
- If the database refuses a pass, it is renewed once and the request is tried again. Only the sign-in service saying the login cannot be renewed ends the login on the device. When that happens the device's copy of the record is removed, and anything that was waiting to be sent is kept and goes when the person signs in again.

## 9. Loose ends

- `public.load_library` is the door the library is loaded through. Between loads it is a stub that nobody may call. It is opened only for one exact file at a time, by fingerprint. See `scripts/load-library.mjs`.
- Supabase's advisor lists one note: `app_private.enrolment` has row level security on and no policies. That is intended. Nobody but the owner should read it.
- There is no way yet to reset a forgotten password from the app, because the project sends no email of its own. The owner sets a new one in the dashboard.
