import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const ids = { admin: '00000000-0000-0000-0000-000000000001', driver: '00000000-0000-0000-0000-000000000002',
  r1: '00000000-0000-0000-0000-000000000003', r2: '00000000-0000-0000-0000-000000000004' };

async function setup() {
  const db = new PGlite();
  await db.exec(`create role anon; create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('t.uid', true),'')::uuid $$;
    create function auth.jwt() returns json language sql as $$ select json_build_object('email', current_setting('t.uid', true) || '@x.test') $$;
    grant usage on schema auth, public to authenticated, anon;`);
  await db.exec(readFileSync(new URL('../supabase/migrations/0001_init.sql', import.meta.url), 'utf8'));
  const as = async (who, sql, args = []) => {
    await db.exec(`reset role; select set_config('t.uid','${ids[who]}',false); set role authenticated;`);
    try { return (await db.query(sql, args)).rows; } finally { await db.exec('reset role'); }
  };
  await db.exec(`update settings set invite_code = 'Pelham22'`);
  for (const who of Object.keys(ids))
    await as(who, `select save_profile($1,'Pelham Manor','Gray Honda','abc1','',true,true,' pelham22 ')`, [who]);
  const day = (await db.query(`select (d::date)::text d from generate_series(ny_today()+1, ny_today()+7, '1 day') d where extract(isodow from d) < 6 limit 1`)).rows[0].d;
  const post = async (seats = 1) => (await as('driver', `select post_ride($1,'18:12','Pelham Manor',$2) id`, [day, seats]))[0].id;
  const list = async who => (await as(who, `select list_rides($1) l`, [day]))[0].l;
  const reqId = async who => (await db.query(`select id from requests where rider_id=$1`, [ids[who]])).rows[0].id;
  const mail = async who => (await db.query(`select subject, body from outbox where to_email=$1`, [ids[who] + '@x.test'])).rows;
  return { db, as, day, post, list, reqId, mail };
}

test('people without a profile and drivers without a plate cannot act', async () => {
  const t = await setup();
  await t.as('r1', `select save_profile('r1','Pelham Manor','','','',true,true)`);
  await assert.rejects(t.as('r1', `select post_ride($1,'18:12','x',1)`, [t.day]), /car and plate/);
  await t.db.exec(`delete from members where id='${ids.r2}'`);
  await assert.rejects(t.list('r2'), /Finish your profile/);
});
test('joining needs the invite code; nobody approves anyone', async () => {
  const t = await setup();
  await t.db.exec(`delete from members where id='${ids.r2}'`);
  await assert.rejects(t.as('r2', `select save_profile('New','x','','','',true,true,'wrong')`), /invite code/);
  await t.as('r2', `select save_profile('New','x','','','',true,true,'PELHAM22')`);
  assert.ok(Array.isArray(await t.list('r2')));
  await t.db.exec(`update settings set invite_code = ''`);
  await t.db.exec(`delete from members where id='${ids.r2}'`);
  await assert.rejects(t.as('r2', `select save_profile('New','x','','','',true,true,'')`), /invite code/);
});
test('under 18 or not agreeing to the terms is refused; tables and helpers are closed', async () => {
  const t = await setup();
  await assert.rejects(t.as('r1', `select save_profile('a','b','','','',false,true)`), /18/);
  await assert.rejects(t.as('r1', `select save_profile('a','b','','','',true,false)`), /Terms/);
  assert.equal((await t.as('r1', 'select * from members').catch(() => [])).length, 0);
  await assert.rejects(t.as('r1', `select notify($1,'s','b')`, [ids.r2]), /permission/);
  assert.equal((await t.as('r1', 'select * from settings').catch(() => [])).length, 0);
});
test('weekday evenings only', async () => {
  const t = await setup();
  await assert.rejects(t.as('driver', `select post_ride($1,'16:00','x',1)`, [t.day]), /4:30 and 10:15/);
  await assert.rejects(t.as('driver', `select post_ride('2020-01-06','18:00','x',1)`), /weekday/);
});
test('the last seat cannot be given twice', async () => {
  const t = await setup(); const ride = await t.post(1);
  await t.as('r1', `select request_seat($1)`, [ride]);
  await t.as('r2', `select request_seat($1)`, [ride]);
  await t.as('driver', `select respond_request($1,true)`, [await t.reqId('r1')]);
  await assert.rejects(t.as('driver', `select respond_request($1,true)`, [await t.reqId('r2')]), /No seats/);
  assert.match((await t.mail('r1')).at(-1).body, /plate ABC1/);
});
test('a driver who removes their plate disappears from the list', async () => {
  const t = await setup(); await t.post();
  await t.as('driver', `select save_profile('driver','Pelham Manor','','','',true,true)`);
  assert.deepEqual(await t.list('r1'), []);
});
test('blocked pairs cannot see or request each other', async () => {
  const t = await setup(); const ride = await t.post();
  await t.as('r1', `select block_member($1)`, [ids.driver]);
  assert.deepEqual(await t.list('r1'), []);
  await assert.rejects(t.as('r1', `select request_seat($1)`, [ride]), /no longer available/);
});
test('cancelling a ride emails waiting riders', async () => {
  const t = await setup(); const ride = await t.post(2);
  await t.as('r1', `select request_seat($1)`, [ride]);
  await t.as('driver', `select cancel_ride($1)`, [ride]);
  assert.equal((await t.mail('r1')).at(-1).subject, 'Your ride was cancelled');
});
test('the rider sets the chip-in up front; the driver sees it; over $10 is refused', async () => {
  const t = await setup(); const ride = await t.post(2);
  await assert.rejects(t.as('r1', `select request_seat($1,11)`, [ride]), /between \$0 and \$10/);
  await t.as('r1', `select request_seat($1,0)`, [ride]);
  assert.match((await t.mail('driver')).at(-1).body, /\$0 chip-in/);
  const reqs = (await t.as('driver', `select my_activity() a`))[0].a.driving[0].requests;
  assert.equal(reqs[0].chip_in, 0);
  await t.as('driver', `select respond_request($1,true)`, [await t.reqId('r1')]);
  assert.match((await t.mail('r1')).at(-1).body, /chip-in: \$0/);
});
test("a rider sees the driver's payment details only after being accepted", async () => {
  const t = await setup(); const ride = await t.post(2);
  await t.as('driver', `select save_pay('','@drv','$drv','',false)`);
  await t.as('r1', `select request_seat($1)`, [ride]);
  const before = (await t.as('r1', `select my_activity() a`))[0].a.riding[0];
  assert.equal(before.pay, null);
  await t.as('driver', `select respond_request($1,true)`, [await t.reqId('r1')]);
  const after = (await t.as('r1', `select my_activity() a`))[0].a.riding[0];
  assert.deepEqual(after.pay, { zelle: '', venmo: 'drv', cashapp: 'drv', apple: '', cash: false });
  assert.equal(JSON.stringify(await t.list('r2')).includes('drv'), false);
});
test('a rider posts a need; drivers are told; a driver fills it and the rider gets a confirmed seat', async () => {
  const t = await setup();
  await t.as('r1', `select post_need($1,'19:17','Pelham Heights',4)`, [t.day]);
  await assert.rejects(t.as('r1', `select post_need($1,'19:17','x',4)`, [t.day]), /already posted/);
  assert.match((await t.mail('driver')).at(-1).body, /needs a ride off the 7:17 train.*\$4 chip-in/);
  const needs = (await t.as('driver', `select list_needs($1) l`, [t.day]))[0].l;
  assert.equal(needs.length, 1);
  assert.deepEqual((await t.as('r1', `select list_needs($1) l`, [t.day]))[0].l, []);
  await t.as('driver', `select fill_need($1)`, [needs[0].id]);
  await assert.rejects(t.as('r2', `select fill_need($1)`, [needs[0].id]), /already took/);
  const mine = (await t.as('r1', `select my_activity() a`))[0].a;
  assert.equal(mine.needs.length, 0);
  assert.equal(mine.riding[0].status, 'accepted');
  assert.equal(mine.riding[0].chip_in, 4);
  assert.match((await t.mail('r1')).at(-1).body, /chip-in: \$4/);
});
test('a rider can cancel a need, and blocked drivers never see it', async () => {
  const t = await setup();
  await t.as('r1', `select block_member($1)`, [ids.r2]);
  await t.as('r1', `select post_need($1,'19:17','x',3)`, [t.day]);
  assert.deepEqual((await t.as('r2', `select list_needs($1) l`, [t.day]))[0].l, []);
  const id = (await t.as('r1', `select my_activity() a`))[0].a.needs[0].id;
  await t.as('r1', `select cancel_need($1)`, [id]);
  assert.deepEqual((await t.as('driver', `select list_needs($1) l`, [t.day]))[0].l, []);
});
test('"same workplace only" hides people with a different work email, both ways; personal email cannot turn it on', async () => {
  const t = await setup();
  await t.post();
  await t.db.exec(`update members set email = 'd@acme.com' where id = '${ids.driver}'; update members set email = 'a@acme.com' where id = '${ids.r1}';
    update members set email = 'b@other.org' where id = '${ids.r2}'`);
  await t.as('driver', `select save_who(true,false,false,false)`);
  assert.equal((await t.list('r1')).length, 1);
  assert.equal((await t.list('r2')).length, 0);
  const ride = (await t.list('r1'))[0].id;
  await assert.rejects(t.as('r2', `select request_seat($1,3)`, [ride]), /no longer available/);
  await t.db.exec(`update members set email = 'x@gmail.com' where id = '${ids.r2}'`);
  await assert.rejects(t.as('r2', `select save_who(true,false,false,false)`), /work email/);
});
test('"only people I have ridden with" shows only past ride partners', async () => {
  const t = await setup();
  await t.post();
  await t.as('r1', `select save_who(false,true,false,false)`);
  assert.equal((await t.list('r1')).length, 0);
  // pretend the driver gave r1 a ride last week
  const old = (await t.db.query(`insert into rides (driver_id, ride_date, train, neighborhood, seats) values ($1, ny_today() - 7, '18:12', 'x', 1) returning id`, [ids.driver])).rows[0].id;
  await t.db.query(`insert into requests (ride_id, rider_id, status) values ($1, $2, 'accepted')`, [old, ids.r1]);
  assert.equal((await t.list('r1')).length, 1);
  assert.equal((await t.list('r2')).length, 1);
});
test('"only women and non-binary people" works both ways and needs the member to describe themselves that way', async () => {
  const t = await setup();
  await t.post();
  await assert.rejects(t.as('r1', `select save_who(false,false,false,true)`), /describe themselves/);
  await t.as('r1', `select save_who(false,false,true,true)`);
  assert.equal((await t.list('r1')).length, 0);
  await t.as('driver', `select save_who(false,false,true,false)`);
  assert.equal((await t.list('r1')).length, 1);
  // r1's posted need is hidden from r2, who has not described themselves that way
  await t.as('r1', `select post_need($1,'19:17','x',3)`, [t.day]);
  assert.equal((await t.as('driver', `select list_needs($1) l`, [t.day]))[0].l.length, 1);
  assert.equal((await t.as('r2', `select list_needs($1) l`, [t.day]))[0].l.length, 0);
});
