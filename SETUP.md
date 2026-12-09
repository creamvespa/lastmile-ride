# Putting Pelham Ride Home online

Not done yet. The app currently runs as a sample-data preview.

1. Database: create a Supabase project and run `supabase/migrations/0001_init.sql`.
2. Put the project URL and publishable key in `web/config.js`.
3. Web address: publish the `web` folder (for example on Netlify) and add that address to Supabase's sign-in redirect list.
4. Email: verify a domain you own in Resend. Use it for both sign-in emails (Supabase custom SMTP) and ride alerts.
5. Deploy `supabase/functions/send-email` with JWT verification off, set RESEND_API_KEY, MAIL_FROM and CRON_SECRET, and schedule it every minute with the `x-cron-secret` header.
6. Pick an invite code and set it in the SQL editor (nobody can join until you do):
   `update settings set invite_code = 'YOUR-CODE';`
   Share the code by word of mouth or on a flyer. Change it the same way if it spreads too far.
   There is no organizer screen. In a real emergency you can shut someone out by hand:
   `update members set status='removed' where email='THEIR EMAIL';`

Before real riders: have a lawyer confirm the carpool chip-in and your liability, write short member rules and a privacy notice, and test with two phones.
