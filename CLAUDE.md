# Pelham Ride Home: handoff (2026-12-08)

## What this is
A web app so approved commuters can offer and request weekday-evening rides home from Pelham Metro-North station.
Why: a coworker needed a car just to get home safely on dark streets without sidewalks.
The owner is a designer (Illustrator, Photoshop). Explain things in plain language.

## Approved decisions
- Simple web app, one station (Pelham). Drivers are commuters parked there.
- Chip-in: rider sets it on the request before the driver accepts (suggested $3, $0 allowed, warning above $5, database refuses over $10, whole dollars). Driver confirms the amount on Accept. Always called "chip-in", never fare/price/offer. Paid directly; the app never handles money. Drivers can list Zelle / Venmo / Cash App / Apple Cash / cash in their profile (`save_pay`); riders see them only after being accepted.
- No organizer role at all (owner's decision 2026-12-08, to limit liability): nobody approves members or checks licenses, insurance or cars. People join with a shared invite code (`settings.invite_code`, set in SQL). No reports; members can only block. Drivers just need car + plate in their profile.
- Members must tick "I agree to the Terms of Use" (owner's draft, in `app/web/app.js`, not lawyer-reviewed); the database stores `terms_accepted_at`.
- Riders with no matching driver can post a need (train, neighborhood, chip-in); all drivers get an email; a driver taps "Give X a ride" and the rider gets a confirmed seat (`post_need`, `list_needs`, `fill_need`, `cancel_need`).
- Optional "Who I ride with" profile settings (`save_who`, checked by `can_pair` in the database, both directions): same work-email domain only (personal domains like gmail can't use it), only people already ridden with, and "only ride with women and non-binary people" (self-described `woman_nb`, never checked; lawyer to confirm it's allowed under NY anti-discrimination law).
- 18+, weekdays, trains arriving 4:30-10:15 PM (widened from 5-8 PM on 2026-12-08), neighborhood only (no addresses), email alerts.
- Design doc: https://claude.ai/artifact/MGrMXavFKryEditJEo2XiP (Word copy in this folder).

## State
- Built in `app/`. `Try the app.html` is a sample-data preview.
- 9 database tests passed (`cd app && npm install && node --test tests/*.test.mjs`).
- NOT online. Real sign-in and email sending are untested. No independent code review yet.
- 2026-12-08: UI redesigned (owner approved): bottom tabs Get a ride / Give a ride / My rides (Organizer tab removed later), profile via header avatar, Figtree font. Canvas: https://claude.ai/artifact/7bD3TYoR9CzLQXbfA51J6k (owner couldn't load it; old local mockup moved to Trash). Old files in `app/.before-redesign/`.
- Train times: drivers pick from `TRAIN_TIMES` in `app/web/config.js` (empty = they type it). `PICKUP_SPOT` there too. Owner filled both in on 2026-12-08 (pickup: Parking Lot Track 4).
- Sample preview is live (public, made-up people only): https://charming-marigold-2faf81.netlify.app, first uploaded by the owner via Netlify Drop from `app/preview-site/`. An empty Netlify project `pelham-ride-home-preview` was also created and can be deleted.
- `Try the app.html` is generated from `app/web`: rerun `python3 app/make-preview.py` after changing those files.
- Node v26 LTS installed 2026-12-08 in `~/.local/node` (PATH set in `~/.zprofile`). 15 database tests pass (incl. invite code, chip-in, payment-details privacy, ride needs, who-I-ride-with).
- To update the live preview: `python3 app/make-preview.py`, copy `Try the app.html` to `app/preview-site/index.html`, then Netlify MCP deploy-site (site id 5babbd52-0e10-409b-b0bb-2b021ad376e5) and run its npx command from `app/preview-site/`.

## Next
1. Owner tries the preview and says what to change.
2. Launch steps are in `app/SETUP.md`. Ask the owner before creating projects, publishing or spending money.
3. Before real riders: lawyer check on carpool chip-in and organizer liability, member rules, privacy notice, two-phone test.

## Open
Pickup spot, neighborhoods served, final app name. Station parking is very limited, so finding drivers is the main risk.
