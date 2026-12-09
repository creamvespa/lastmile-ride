# Pelham Ride Home

A small web app so approved commuters can offer and request weekday-evening rides home from Pelham Metro-North station.

- `web/`: the app (plain HTML/CSS/JS, no build step). Netlify publishes this folder.
- `supabase/migrations/`: the database. Every rule lives in SQL functions here.
- `supabase/functions/send-email/`: sends queued emails through Resend.
- `tests/`: database tests. Run `npm install && npm test`.
- `SETUP.md`: launch steps. `CLAUDE.md`: decisions and handoff notes.

**Not open to real riders yet.** The Terms of Use are a draft awaiting a lawyer's review.

No secrets go in this repo. `web/config.js` holds only the Supabase URL and the publishable key, which are safe to be public. Other keys live in Supabase or Netlify settings.
