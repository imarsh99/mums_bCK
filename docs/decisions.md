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
