# Backlog

What is known and not done. When an item is done, take it out of here and say so in `docs/decisions.md`.

## Waiting on the family

- **The first real sign in.** Nobody has signed in to the live site yet. The first login made in the dashboard is also the first proof that a new login joins the family by itself (`docs/security.md`, section 7).
- **Close enrolment.** Once every login the family needs has been made in the dashboard and each one is a member, shut the door (`docs/security.md`, section 4). Until then a confirmed login joins by itself, up to four.
- **Her own phone.** Safari on a real iPhone or iPad has not been seen. Everything was looked at in Chrome at phone and tablet widths.

## Not built yet

- Uploads of scans and letters.
- Reminders.
- Printing the summary for an appointment.
- Resetting a forgotten password from the app. The project sends no email of its own, so the owner sets a new one in the dashboard.
- Opening with no connection. A page that is already open keeps working when the connection drops: it keeps what is logged and sends it when the connection is back. A page that has been closed cannot be opened again until then, because the app's own files are not kept on the device.
- An address of its own. The site is at mums-back.netlify.app.
- Deploying by itself. Netlify is not linked to GitHub, so every deploy is done by hand from a clean copy (`CLAUDE.md`, Deploying).

## Small things seen

- **The Now line on the chart of the day** is drawn over the marks. For a while after a pain score is logged, the line covers part of its number (`src/components/DayChart.tsx`). The entry is in plain words under Today's Entries all the same.
- **The library has not been read by a clinician.** It is the family's own research, put into plain words, with its sources listed on each page.
