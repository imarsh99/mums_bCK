# Decisions

Entries are never deleted, only superseded.

- 2026-12-30. Ian: this is a completely separate app. It is not built in the Dune Hub and has nothing to do with the family paper. Working title "Mum's Back". Hosting can be Netlify under any address that works, with a login for mum and dad.
- 2026-12-30. Ian: she gets all of the research. Summaries are easy to find and the detail sits underneath.
- 2026-12-30. Ian: build the bones first and refine. A basic version is wanted within a couple of days. The pain specialist appointment is in February 2027.
- 2026-12-30. The build's choice: the app records and never advises. It shows when each medicine was last logged and nothing about when a next dose may be taken. A test holds this.
- 2026-12-30. The build's choice: pressing the same medicine again within 20 minutes asks whether it is the same dose or another one. It guards against a double press. It is not a rule about dosing.
- 2026-12-30. The build's choice: "It's working" is tied to the latest when-needed medicine taken in the six hours before it, and otherwise to the latest dose of anything. A routine slow release tablet taken after a when-needed one would otherwise be credited with relief it did not give. "It's wearing off" closes the latest open spell of relief within a day.
- 2026-12-30. The build's choice: "usually" in the summary is the middle value of what was marked, and averages for a day are taken over the days that have entries, not over every day in the range. The summary says both.
- 2026-12-30. The build's choice: every day and clock time is worked out in one home time zone, set in the seed, so an entry is on the same day for someone looking from another state. The About page can switch to the device's own clock.
- 2026-12-30. The build's choice: her details, her research and her records stay out of the repo. They are read from `private/` at build time and will live in the database once the app is hosted.
- 2026-12-30. The build's choice: the typeface is Source Sans 3. The first choice, Atkinson Hyperlegible, draws its zero with a slash, which made "call 000" and every clock time read oddly. Body text is regular weight, not light, so that it can be read at eighty.
- 2026-12-30. The build's choice: on a phone a table folds into one block for each row, so nothing has to be scrolled sideways.
- 2026-12-30. The build's choice: the library's wording was rewritten from the research report in the second person, with every quotation from a source put into plain words. Each page lists the sources the report gave for it.
- 2026-12-30. Not built yet: hosting, logins, a shared database, uploads of scans and letters, reminders, printing, and a way to add research without a rebuild.
- 2026-12-30. Ian: go ahead and host it. He made the GitHub repo and the Supabase project himself (both named `mums_bCK`), because the cost of a new project has to be accepted by the account's owner.
- 2026-12-30. Supersedes "Not built yet: hosting, logins, a shared database, ... and a way to add research without a rebuild". Built: hosting at https://mums-back.netlify.app, a login for each person, one record shared by every device, and the library read from the database. Still not built: uploads of scans and letters, reminders, printing, and resetting a password from the app.
- 2026-12-30. The build's choice: the record is kept in a Supabase project of its own in Sydney, so her data stays in Australia and shares nothing with any other project.
- 2026-12-30. The build's choice: the website carries no data. The hosted build is an empty shell that asks for a login, and a check fails the build if anything of hers is in it. The preview build is the only one that carries data files.
- 2026-12-30. The build's choice: logins are an email and a password, made by Ian in the Supabase dashboard. The builder never sets, sees or types a password. A login whose email is confirmed joins the family while enrolment is open, up to four, and enrolment is to be closed once the family is in (`docs/security.md`, section 4).
- 2026-12-30. The build's choice: the screens write to a store on the device and never wait for the internet. A sync engine sends each change to the record and brings back what changed elsewhere, about once a minute and whenever something is logged. A change that has not reached the record waits on the device, survives the app being closed, and the app says it is not sent yet.
- 2026-12-30. The build's choice: when two devices change the same entry, the change the record hears last stands. The family is small and this is rare. A removed entry is marked, not deleted, so the removal reaches every device and an undo works across them.
- 2026-12-30. The build's choice: nobody can delete from the record through the app, and nobody but the database's owner can write the library or the household's settings.
- 2026-12-30. The build's choice: the first time a device opens the record it reads all of it before showing anything, so nobody sees an empty diary and thinks the entries are gone. After that it opens from what the device kept.
- 2026-12-30. The build's choice: "Erase Everything On This Device" and the sample entries are not offered in the hosted app. Signing out removes the record's copy from the device and asks first.
- 2026-12-30. The build's choice: the typeface is served with the app, not fetched from a font service, and the site may talk only to its own database (`public/_headers`).
- 2026-12-30. The build's choice: the library is loaded by fingerprint. The database accepts one exact file, named by its SHA-256, and the tables are fingerprinted afterwards and compared with the pages on disk. The pages never pass through anyone's hands (`scripts/load-library.mjs`).
- 2026-12-30. The build's choice: the people who can be named as logging are Mum, Dad and Ian, held in the household's settings in the database, with Ian named as the person to ask about a login.
