# Pelham Ride Home Implementation Plan

> **For agentic workers:** use superpowers:executing-plans. Steps use checkboxes.

**Goal:** A web app where approved commuters offer and request evening rides home from Pelham station.
**Architecture:** Static web page + Supabase (email sign-in, Postgres). Tables are closed to clients; every read and write goes through a checked database function. Emails queue in `outbox` and an edge function sends them.
**Tech:** Plain HTML/CSS/JS, Postgres SQL, node:test with PGlite.
**Spec:** "Pelham Ride Home: Design Plan" (approved 2026-12-08).

## Global Constraints
- Weekdays only, train arrivals 17:00-20:00, America/New_York.
- $3 chip-in, paid directly; the app never handles money.
- Members 18+, approved by the organizer; drivers also need license/insurance/plate checked. No document copies stored.
- Only neighborhood is shown, never a home address.

## Review Focus
1. Two riders accepted for the last seat: second accept is refused.
2. Driver changes car or plate: must be re-checked.
3. Paused or removed member: their rides vanish and they cannot act.
4. Blocked pair: neither sees or requests the other.
5. Cancelled ride: every pending/accepted rider is emailed with bus/taxi options.

## Task 1: Database rules
Files: `supabase/migrations/0001_init.sql`, `tests/db.test.mjs`
Functions: save_profile, my_profile, list_rides(date), post_ride(date,time,neighborhood,seats), request_seat(ride), respond_request(request,accept), cancel_ride, cancel_request, my_activity, block_member, report_member, admin_members, admin_set_member, admin_reports.
- [ ] Write tests for each Review Focus line plus approval and date/time limits; run, see them fail.
- [ ] Write SQL; run `node --test`; all pass; commit.

## Task 2: Screens
Files: `web/index.html`, `web/app.js`, `web/api.js`, `web/style.css`, `web/config.js`
`api.js` calls the functions above; with no config it runs a labelled sample-data preview.
- [ ] Rider list, request, share my ride, report/block; driver post/accept/cancel; profile; organizer approvals; empty state with bus/taxi options.
- [ ] Click through in a browser with no console errors; commit.

## Task 3: Email sender and setup notes
Files: `supabase/functions/send-email/index.ts`, `SETUP.md`
- [ ] Send unsent outbox rows through Resend; document launch steps.
