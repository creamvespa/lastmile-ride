// Sends queued emails. Run on a one-minute schedule. Needs RESEND_API_KEY, MAIL_FROM and CRON_SECRET.
import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async (req) => {
  const secret = Deno.env.get('CRON_SECRET');
  if (!secret || req.headers.get('x-cron-secret') !== secret) return new Response('forbidden', { status: 403 });
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data, error } = await db.from('outbox').select('*').is('sent_at', null).order('id').limit(50);
  if (error) return new Response(error.message, { status: 500 });
  let sent = 0;
  for (const m of data) {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${Deno.env.get('RESEND_API_KEY')}`, 'Content-Type': 'application/json', 'Idempotency-Key': `outbox-${m.id}` },
      body: JSON.stringify({ from: Deno.env.get('MAIL_FROM'), to: m.to_email, subject: m.subject, text: m.body }),
    });
    if (res.ok) { await db.from('outbox').update({ sent_at: new Date().toISOString() }).eq('id', m.id); sent++; }
  }
  return Response.json({ sent });
});
