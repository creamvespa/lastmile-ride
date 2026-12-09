import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
export const DEMO = !SUPABASE_URL;

let client;
async function supa() {
  if (!client) {
    const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
    client = createClient(SUPABASE_URL, SUPABASE_KEY);
  }
  return client;
}

export async function signedIn() {
  if (DEMO) return true;
  return !!(await (await supa()).auth.getSession()).data.session;
}
export async function signIn(email) {
  const { error } = await (await supa()).auth.signInWithOtp({ email, options: { emailRedirectTo: location.href.split('#')[0] } });
  if (error) throw error;
}
export async function signOut() { await (await supa()).auth.signOut(); }

export async function call(fn, args = {}) {
  if (DEMO) return structuredClone(demo[fn](args) ?? null);
  const { data, error } = await (await supa()).rpc(fn, args);
  if (error) throw error;
  return data;
}

// ---- Sample data for the preview. Nothing here is real or saved. ----
const me = { id: 'me', email: 'you@acme-sample.com', only_workplace: false, only_known: false, woman_nb: false, only_women: false, name: 'You', neighborhood: 'Pelham Manor', car: 'Blue Subaru', plate: 'SAMPLE1', photo: '', status: 'approved', terms_accepted_at: 'x', pay_zelle: '', pay_venmo: '', pay_cashapp: '', pay_apple: '', pay_cash: true };
let rides = [{ id: 1, train: '18:05:00', neighborhood: 'Pelham Manor', driver_id: 'a', driver: 'Maria', car: 'Gray Honda', plate: 'SAMPLE2', photo: '', seats_left: 2, my_status: null, work: true, known: true, wnb: true },
  { id: 2, train: '18:47:00', neighborhood: 'Pelham Heights', driver_id: 'c', driver: 'Sam', car: 'White Toyota', plate: 'SAMPLE4', photo: '', seats_left: 1, my_status: null, work: false, known: false }];
let driving = [], riding = [], next = 10;
// Sample: Devon needs a ride off the 7:17. Your own posted needs get taken by Sam about 5 seconds later.
let needs = [{ id: 5, mine: false, train: '19:17:00', neighborhood: 'Pelham Heights', chip_in: 3, rider_id: 'b', rider: 'Devon', photo: '', work: true, known: false }];
// Sample: Maria works where you do, has driven you before and describes herself as a woman; Sam and Devon don't fit any of these.
const fits = x => (!me.only_workplace || x.work) && (!me.only_known || x.known) && (!me.only_women || x.wnb);

const demo = {
  my_profile: () => me,
  save_pay: a => { Object.assign(me, { pay_zelle: a.p_zelle, pay_venmo: a.p_venmo.replace(/^@/, ''), pay_cashapp: a.p_cashapp.replace(/^\$/, ''), pay_apple: a.p_apple, pay_cash: a.p_cash }); },
  save_profile: a => {
    if (!a.p_adult) throw new Error('Members must be 18 or older');
    if (!a.p_terms) throw new Error('Please agree to the Terms of Use');
    Object.assign(me, { name: a.p_name, neighborhood: a.p_neighborhood, car: a.p_car, plate: a.p_plate, photo: a.p_photo }); },
  list_rides: () => rides.filter(fits),
  save_who: a => { if (a.p_only_women && !a.p_woman_nb) throw new Error('"Only ride with women and non-binary people" is for members who describe themselves that way');
    Object.assign(me, { only_workplace: a.p_only_workplace, only_known: a.p_only_known, woman_nb: a.p_woman_nb, only_women: a.p_only_women }); },
  request_seat: ({ p_ride, p_chip_in = 3 }) => {
    const r = rides.find(x => x.id === p_ride); r.my_status = 'pending';
    riding.push({ id: ++next, status: 'pending', chip_in: p_chip_in, asked: Date.now(), ride_date: today(), train: r.train, driver_id: r.driver_id, driver: r.driver, car: r.car, plate: r.plate, driver_ok: true });
  },
  cancel_request: ({ p_request }) => { const q = riding.find(x => x.id === p_request); riding = riding.filter(x => x !== q); rides.forEach(r => { if (r.driver_id === q.driver_id) r.my_status = null; }); },
  post_ride: a => { driving.push({ id: ++next, ride_date: a.p_date, train: a.p_train, neighborhood: a.p_neighborhood, seats: a.p_seats,
    requests: [{ id: ++next, rider_id: 'b', rider: 'Devon', photo: '', status: 'pending', chip_in: 3 }] }); },
  cancel_ride: ({ p_ride }) => { driving = driving.filter(r => r.id !== p_ride); },
  respond_request: ({ p_request, p_accept }) => { for (const r of driving) { const q = r.requests.find(x => x.id === p_request); if (q) { if (p_accept) q.status = 'accepted'; else r.requests = r.requests.filter(x => x !== q); } } },
  my_activity: () => {  // In the preview, the driver says yes about 5 seconds after you ask.
    riding.forEach(q => { if (q.status === 'pending' && Date.now() - q.asked > 5000) { q.status = 'accepted'; q.pay = { zelle: '', venmo: q.driver.toLowerCase() + '-sample', cashapp: '', apple: '', cash: true }; rides.forEach(r => { if (r.driver_id === q.driver_id) r.my_status = 'accepted'; }); } });
    needs.filter(n => n.mine && Date.now() - n.asked > 5000).forEach(n => { needs = needs.filter(x => x !== n);
      riding.push({ id: ++next, status: 'accepted', chip_in: n.chip_in, ride_date: n.ride_date, train: n.train, driver_id: 'c', driver: 'Sam', car: 'White Toyota', plate: 'SAMPLE4', driver_ok: true,
        pay: { zelle: '', venmo: '', cashapp: 'sam-sample', apple: '', cash: true } }); });
    return { driving, riding, needs: needs.filter(n => n.mine) };
  },
  post_need: a => {
    if (!a.p_train) throw new Error('Pick your train first');
    if (needs.some(n => n.mine && n.ride_date === a.p_date && n.train === a.p_train)) throw new Error('You already posted that you need this train');
    needs.push({ id: ++next, mine: true, asked: Date.now(), ride_date: a.p_date, train: a.p_train, neighborhood: a.p_neighborhood, chip_in: a.p_chip_in });
  },
  list_needs: () => needs.filter(n => !n.mine && fits(n)),
  cancel_need: ({ p_need }) => { needs = needs.filter(n => n.id !== p_need); },
  fill_need: ({ p_need }) => {
    const n = needs.find(x => x.id === p_need); needs = needs.filter(x => x !== n);
    driving.push({ id: ++next, ride_date: today(), train: n.train, neighborhood: n.neighborhood, seats: 1,
      requests: [{ id: ++next, rider_id: n.rider_id, rider: n.rider, photo: '', status: 'accepted', chip_in: n.chip_in }] });
  },
  block_member: ({ p_other }) => { needs = needs.filter(n => n.rider_id !== p_other); rides = rides.filter(r => r.driver_id !== p_other); riding = riding.filter(r => r.driver_id !== p_other); driving.forEach(r => { r.requests = r.requests.filter(q => q.rider_id !== p_other); }); },
};
export function today() { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date()); }
