import { DEMO, call, signedIn, signIn, signOut, today } from './api.js';
import { TRAIN_TIMES, PICKUP_SPOT } from './config.js';

const $ = id => document.getElementById(id);
const view = $('view'), tabs = $('tabs'), msg = $('msg');
let me, tab = 'ride', date = nextWeekday(today()), train = null, seats = 2, asking = null, needing = false;
// Matches is_public_domain() in the database: personal email services say nothing about a shared workplace.
const PERSONAL_EMAIL = ['gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'hotmail.com', 'outlook.com', 'live.com', 'msn.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'protonmail.com', 'proton.me', 'verizon.net', 'optonline.net', 'optimum.net', 'comcast.net', 'att.net'];
const SUGGESTED_CHIP_IN = 3, CHIP_IN_MAX = 10, CHIP_IN_WARN = 5;  // dollars; the database also refuses over $10

// Build elements with textContent only, so member-typed text is never run as code.
function h(tag, props = {}, ...kids) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids.flat(3).filter(k => k !== null && k !== false && k !== undefined));
  return el;
}
// Icons are fixed strings written here, never member text.
const ICONS = {
  car: '<path d="M5 17h14v-5l-2-5H7l-2 5v5z"/><circle cx="8" cy="17" r="1.6"/><circle cx="16" cy="17" r="1.6"/><path d="M5 12h14"/>',
  plus: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
  list: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M8 3v4M16 3v4M4 10h16"/>',
  pin: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  money: '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.5-1-1.6-1.5-3-1.5-1.7 0-3 .8-3 2s1.3 1.7 3 2 3 .8 3 2-1.3 2-3 2c-1.4 0-2.5-.5-3-1.5M12 6.5v11"/>',
  share: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
};
function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true');
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  s.innerHTML = ICONS[name];
  return s;
}

// ---- Dates and times ----
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
function nextWeekday(iso) { while (new Date(iso + 'T12:00:00Z').getUTCDay() % 6 === 0) iso = addDays(iso, 1); return iso; }
const weekday = (d, style = 'short') => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: style, timeZone: 'UTC' });
function dayLabel(d) {
  if (d === today()) return 'Tonight';
  if (d === addDays(today(), 1)) return 'Tomorrow';
  return weekday(d, 'long');
}
const clock = t => { const [hh, mm] = t.split(':'); return `${hh % 12 || 12}:${mm} PM`; };
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const trainChoices = () => DEMO && !TRAIN_TIMES.length ? ['17:12', '17:42', '18:12', '18:42', '19:12', '19:42'] : TRAIN_TIMES;

// ---- Small building blocks ----
const button = (text, onclick, cls = '') => h('button', { type: 'button', className: cls, onclick: () => run(onclick) }, text);
async function run(fn) { msg.textContent = ''; try { await fn(); } catch (e) { msg.textContent = e.message; msg.scrollIntoView({ block: 'nearest' }); } }
const act = (fn, args) => async () => { await call(fn, args); await render(); };
function go(name) { tab = name; window.scrollTo(0, 0); run(render); }

const avatar = (name, photo, cls = '') => photo ? h('img', { className: 'avatar ' + cls, src: photo, alt: '' }) : h('span', { className: 'avatar ' + cls, ariaHidden: 'true', textContent: name[0] });
const info = (iconName, ...text) => h('div', { className: 'info' }, icon(iconName), h('span', {}, ...text));
const backup = () => h('p', { className: 'muted' }, 'Backup: Bee-Line bus ', h('a', { href: 'tel:9148137777', textContent: '914-813-7777' }), ' or a local taxi.');
const pickup = () => PICKUP_SPOT ? ['Meet at ', h('strong', { textContent: PICKUP_SPOT }), ' when your train gets in'] : ['Meet at the station pickup spot when your train gets in'];

async function block(id, name) { if (confirm(`Block ${name}? You won't see each other's rides again.`)) await act('block_member', { p_other: id })(); }
// Block sits behind a small menu so the card's main action stays the obvious one.
const safetyLinks = (id, name) => h('details', { className: 'more' }, h('summary', { textContent: 'More' }), button(`Block ${name}`, () => block(id, name), 'link'));
const safetyBox = (id, name) => h('div', { className: 'safety' }, h('span', { textContent: 'Something not right?' }),
  h('div', { className: 'row' }, button(`Block ${name}`, () => block(id, name), 'quiet')),
  h('a', { className: 'emergency', href: 'tel:911', textContent: 'Emergency? Call 911' }));

async function share(r) {
  const text = `I'm getting a ride home from Pelham station off the ${clock(r.train)} train with ${r.driver}, ${r.car}, plate ${r.plate}.`;
  if (navigator.share) await navigator.share({ text }).catch(() => {});
  else { await navigator.clipboard.writeText(text); alert('Copied. Paste it into a text to someone you trust.'); }
}

function dayPicker() {
  const first = nextWeekday(today()), second = nextWeekday(addDays(first, 1));
  if (![first, second].includes(date)) date = first;
  return h('div', { className: 'segmented', role: 'group', ariaLabel: 'Which evening' }, [first, second].map(d =>
    h('button', { type: 'button', ariaPressed: String(d === date), onclick: () => { date = d; run(render); } }, `${dayLabel(d)} · ${weekday(d)}`)));
}

// ---- Get a ride ----
// The rider sets the chip-in before asking, so the driver decides with a clear number and nobody talks money in the car.
// A -/+ chip-in picker. Returns the pieces to place, and get() for the current amount.
function chipPicker(onChange) {
  let amount = SUGGESTED_CHIP_IN;
  const out = h('output', { ariaLive: 'polite' }), warn = h('p', { className: 'chip-warn', role: 'status' });
  const update = () => {
    out.value = `$${amount}`;
    warn.textContent = amount > CHIP_IN_WARN ? "That's more than gas for a short local ride. Keeping it small keeps this a shared-cost carpool." : '';
    onChange(amount);
  };
  const step = d => () => { amount = Math.min(CHIP_IN_MAX, Math.max(0, amount + d)); update(); };
  const parts = [h('span', { className: 'label', textContent: 'Your chip-in' }),
    h('div', { className: 'row', style: 'align-items:center' },
      h('div', { className: 'stepper' },
        h('button', { type: 'button', ariaLabel: 'One dollar less', onclick: step(-1) }, '−'), out,
        h('button', { type: 'button', ariaLabel: 'One dollar more', onclick: step(1) }, '+')),
      h('span', { className: 'muted', textContent: `Suggested: $${SUGGESTED_CHIP_IN}. $0 is fine too.` })),
    h('p', { className: 'muted', textContent: 'Toward gas and wear. Paid directly to the driver. Not a fare.' }), warn];
  return { parts, get: () => amount, start: update };
}
function chipInPanel(r) {
  const send = h('button', { type: 'button', className: 'primary' });
  const chip = chipPicker(a => { send.textContent = a ? `Ask ${r.driver}, with a $${a} chip-in` : `Ask ${r.driver}, no chip-in`; });
  send.onclick = () => run(async () => { await call('request_seat', { p_ride: r.id, p_chip_in: chip.get() }); asking = null; go('trips'); });
  chip.start();
  return h('div', { className: 'chip-panel' }, chip.parts, send, button('Not now', () => { asking = null; return render(); }, 'link'));
}
// "I need a ride off this train": drivers get an email and can take the rider.
function needPanel() {
  let need = null;
  const send = h('button', { type: 'button', className: 'primary' });
  const choices = trainChoices();
  const chip = chipPicker(() => update());
  const update = () => { send.disabled = !need; send.textContent = need ? `Post: I need a ride off the ${clock(need)}` : 'Pick your train first'; };
  const chips = choices.map(t => h('button', { type: 'button', ariaPressed: 'false', onclick: e => { need = t; chips.forEach(c => c.ariaPressed = String(c === e.currentTarget)); update(); } }, clock(t)));
  const timeField = choices.length ? h('div', { className: 'chips', role: 'group', ariaLabel: 'Train arrival time' }, chips)
    : h('input', { id: 'needTrain', type: 'time', min: '16:30', max: '22:15', oninput: e => { need = e.target.value || null; update(); } });
  const hood = h('input', { id: 'needHood', value: me.neighborhood || '', autocomplete: 'off' });
  send.onclick = () => run(async () => {
    await call('post_need', { p_date: date, p_train: need, p_neighborhood: hood.value, p_chip_in: chip.get() });
    needing = false; go('trips');
  });
  chip.start();
  return h('div', { className: 'card chip-panel' },
    h('strong', { style: 'font-size:18px', textContent: `Post that you need a ride ${dayLabel(date).toLowerCase()}` }),
    h('p', { className: 'muted', textContent: "Drivers get an email. If one takes you, you'll get an email with their car and plate." }),
    choices.length ? h('span', { className: 'label', textContent: 'Your train gets in at' }) : h('label', { htmlFor: 'needTrain', textContent: 'Your train gets in at' }), timeField,
    h('label', { htmlFor: 'needHood', textContent: 'Heading toward (neighborhood, never your address)' }), hood,
    chip.parts, send, button('Not now', () => { needing = false; return render(); }, 'link'));
}
const needButton = cls => button('Post that you need a ride', () => { needing = true; return render(); }, cls);
// After acceptance: how to send the chip-in, from the driver's own choices. The rider pays them directly.
function payBox(q) {
  const p = q.pay, ways = [
    p.zelle && ['Zelle', p.zelle], p.venmo && ['Venmo', '@' + p.venmo, 'Choose Friends & Family'],
    p.cashapp && ['Cash App', '$' + p.cashapp], p.apple && ['Apple Cash', p.apple], p.cash && ['Cash', 'Hand it to ' + q.driver]].filter(Boolean);
  return h('div', { className: 'plate-row', style: 'flex-direction:column;align-items:stretch;gap:8px' },
    h('strong', { style: 'color:var(--ink);font-size:15px', textContent: `How to send your $${q.chip_in} chip-in` }),
    ways.length ? ways.map(([how, to, note]) => h('div', { className: 'pay-way' }, h('span', { textContent: how }),
      h('span', {}, h('strong', { textContent: to }), note ? h('small', { textContent: note }) : null)))
      : h('span', { textContent: `Ask ${q.driver} how they'd like it.` }),
    h('span', { className: 'muted', textContent: 'Send it yourself from your own app. Pelham Ride Home never handles money.' }));
}
const chipLine = (amount, driver) => amount ? info('money', 'Your chip-in: ', h('strong', { textContent: `$${amount}` }), `, paid to ${driver} directly. Not a fare.`) : info('money', 'No chip-in for this ride');

function rideCard(r) {
  const left = r.seats_left;
  const action = r.my_status === 'declined' ? h('p', { className: 'muted', textContent: `${r.driver} can't take you this time. Try another ride.` })
    : r.my_status ? [h('p', { className: 'muted', textContent: `You asked ${r.driver}. You'll get an email when they answer.` }), button('See my rides', () => go('trips'), 'secondary')]
    : left > 0 ? (asking === r.id ? chipInPanel(r) : button(`Ask ${r.driver} for a seat`, () => { asking = r.id; return render(); }, 'primary')) : null;
  return h('article', { className: 'card' },
    h('div', { className: 'ride-top' },
      h('div', { className: 'time' }, h('small', { textContent: 'Your train arrives' }), h('strong', { textContent: clock(r.train) })),
      h('span', { className: 'pill' + (left === 1 ? ' low' : left < 1 ? ' gray' : ''), textContent: left > 0 ? `${plural(left, 'seat')} left` : 'Full' })),
    h('div', { className: 'who' }, avatar(r.driver, r.photo), h('div', {}, h('strong', { textContent: r.driver }), h('span', { className: 'muted', textContent: `${r.car} · heading to ${r.neighborhood}` }))),
    action, safetyLinks(r.driver_id, r.driver));
}
async function rideView() {
  const [rides, mine] = await Promise.all([call('list_rides', { p_date: date }), call('my_activity')]);
  const accepted = mine.riding.filter(q => q.status === 'accepted' && q.driver_ok);
  return [
    accepted.length ? h('div', { className: 'card' }, h('strong', { textContent: `You have a ride ${dayLabel(accepted[0].ride_date).toLowerCase()} with ${accepted[0].driver}.` }), button('See the details', () => go('trips'), 'secondary')) : null,
    dayPicker(),
    me.only_workplace || me.only_known || me.only_women ? h('p', { className: 'muted' }, `Showing only ${[me.only_workplace && 'people from your workplace', me.only_known && "people you've ridden with", me.only_women && 'women and non-binary people'].filter(Boolean).join(' and ')}. `,
      h('a', { href: '#', textContent: 'Change', onclick: e => { e.preventDefault(); go('me'); } })) : null,
    needing ? needPanel()
    : rides.length ? [h('p', { className: 'section-label', textContent: `${plural(rides.length, 'driver')} leaving Pelham station` }), rides.map(rideCard),
        h('div', { className: 'card' }, h('strong', { textContent: "Don't see your train?" }), needButton('secondary'))]
      : h('div', { className: 'card' }, h('strong', { textContent: `No drivers for ${dayLabel(date).toLowerCase()} yet.` }),
          h('p', { textContent: 'Post the train you need. Drivers get an email and can offer to take you.' }), needButton('primary'),
          h('p', { className: 'muted', textContent: "A ride isn't guaranteed, so keep a backup plan." }), backup())];
}

// ---- Give a ride ----
function needCard(n) {
  return h('article', { className: 'card' },
    h('div', { className: 'ride-top' },
      h('div', { className: 'time' }, h('small', { textContent: 'Their train arrives' }), h('strong', { textContent: clock(n.train) })),
      h('span', { className: 'pill low', textContent: n.chip_in ? `$${n.chip_in} chip-in` : 'No chip-in' })),
    h('div', { className: 'who' }, avatar(n.rider, n.photo), h('div', {}, h('strong', { textContent: n.rider }), h('span', { className: 'muted', textContent: `Heading to ${n.neighborhood}` }))),
    button(`Give ${n.rider} a ride`, async () => {
      if (confirm(n.chip_in ? `You are accepting a ride with a $${n.chip_in} chip-in toward costs. You will collect it directly from the rider.` : 'You are accepting a ride with no chip-in.')) {
        await call('fill_need', { p_need: n.id }); go('trips'); }
    }, 'primary'),
    safetyLinks(n.rider_id, n.rider));
}
async function driveView() {
  if (!me.car || !me.plate) return h('div', { className: 'card' }, h('strong', { textContent: 'Before you can drive' }),
    h('p', { textContent: 'Add your car and plate to your profile, so riders can find your car.' }),
    button('Open my profile', () => go('me'), 'secondary'));

  const choices = trainChoices();
  if (train && choices.length && !choices.includes(train)) train = null;
  const submit = h('button', { type: 'button', className: 'primary' });
  const count = h('output', { ariaLive: 'polite' });
  const update = () => {
    count.value = seats;
    submit.disabled = !train;
    submit.textContent = train ? `Offer ${plural(seats, 'seat')} on the ${clock(train)}` : 'Pick your train first';
  };
  let trainField;
  if (choices.length) {
    const chips = choices.map(t => h('button', { type: 'button', ariaPressed: String(t === train), onclick: () => { train = t; chips.forEach(c => c.ariaPressed = String(c === chipFor(t))); update(); } }, clock(t)));
    const chipFor = t => chips[choices.indexOf(t)];
    trainField = [h('div', { className: 'chips', role: 'group', ariaLabel: 'Train arrival time' }, chips),
      DEMO && !TRAIN_TIMES.length ? h('p', { className: 'muted', textContent: 'Sample times. The real list comes from the Metro-North schedule.' }) : null];
  } else {
    const t = h('input', { id: 'train', type: 'time', min: '16:30', max: '22:15', value: train || '', oninput: e => { train = e.target.value || null; update(); } });
    trainField = t;
  }
  const hood = h('input', { id: 'hood', value: me.neighborhood || '', autocomplete: 'off' });
  submit.onclick = () => run(async () => {
    await call('post_ride', { p_date: date, p_train: train, p_neighborhood: hood.value, p_seats: seats });
    train = null; go('trips');
  });
  const stepper = h('div', { className: 'stepper' },
    h('button', { type: 'button', ariaLabel: 'One fewer seat', onclick: () => { seats = Math.max(1, seats - 1); update(); } }, '−'), count,
    h('button', { type: 'button', ariaLabel: 'One more seat', onclick: () => { seats = Math.min(4, seats + 1); update(); } }, '+'));
  update();
  const needs = await call('list_needs', { p_date: date });
  return [
    h('h2', { textContent: '1. Which evening?' }), dayPicker(),
    needs.length ? [h('p', { className: 'section-label', textContent: `${plural(needs.length, 'neighbor')} ${needs.length === 1 ? 'needs' : 'need'} a ride ${dayLabel(date).toLowerCase()}` }), needs.map(needCard)] : null,
    needs.length ? h('h2', { textContent: 'Or offer seats on your train' }) : null,
    choices.length ? h('h2', { textContent: '2. Your train gets in at' }) : h('label', { htmlFor: 'train', textContent: '2. Your train gets in at' }), trainField,
    h('div', { className: 'form-grid', style: 'margin-top:16px' },
      h('div', {}, h('label', { htmlFor: 'hood', textContent: '3. Heading toward' }), hood),
      h('div', {}, h('span', { className: 'label', textContent: '4. Seats' }), stepper)),
    h('div', { className: 'card' }, info('pin', PICKUP_SPOT ? ['Riders meet you at ', h('strong', { textContent: PICKUP_SPOT })] : 'Riders meet you at the station pickup spot')),
    submit];
}

// ---- My rides ----
function ridingCard(q) {
  const off = q.status === 'declined' || !q.driver_ok, ok = q.status === 'accepted' && !off;
  return h('article', { className: 'card' },
    h('strong', { textContent: `${dayLabel(q.ride_date)} · ${clock(q.train)} train` }),
    off ? null : h('ol', { className: 'steps', ariaLabel: 'Ride progress' },
      h('li', { className: 'done', textContent: 'Asked' }), h('li', { className: ok ? 'done' : '', textContent: 'Accepted' }), h('li', { textContent: 'Meet up' })),
    h('div', { className: 'who' }, avatar(q.driver, q.photo, 'big'), h('div', {},
      h('strong', { style: 'font-size:20px', textContent: off ? `${q.driver} can't take you` : ok ? `${q.driver} is driving you` : `Waiting for ${q.driver}` }),
      h('span', { className: 'muted', textContent: off ? 'Try another ride, or make another plan.' : ok ? q.car : "You'll get an email when they answer." }))),
    ok ? [h('div', { className: 'plate-row' }, h('span', { textContent: 'Look for this plate' }), h('span', { className: 'plate', textContent: q.plate })),
      info('pin', ...pickup()), chipLine(q.chip_in, q.driver), q.chip_in && q.pay ? payBox(q) : null,
      h('button', { type: 'button', className: 'primary', onclick: () => run(() => share(q)) }, icon('share'), 'Share my ride with someone I trust')]
      : off ? backup() : [chipLine(q.chip_in, q.driver), backup()],
    q.status !== 'declined' ? button(ok ? "I don't need this ride" : 'Cancel my request', act('cancel_request', { p_request: q.id }), 'secondary') : null,
    safetyBox(q.driver_id, q.driver));
}
function drivingCard(r) {
  const status = { pending: 'Wants a seat', accepted: 'Riding with you' };
  return h('article', { className: 'card' },
    h('div', { className: 'ride-top' },
      h('div', { className: 'time' }, h('small', { textContent: `${dayLabel(r.ride_date)} · to ${r.neighborhood}` }), h('strong', { textContent: clock(r.train) })),
      h('span', { className: 'pill gray', textContent: plural(r.seats, 'seat') })),
    r.requests.length ? r.requests.map(q => h('div', { className: 'card', style: 'margin:0;background:var(--paper)' },
      h('div', { className: 'who' }, avatar(q.rider, q.photo), h('div', {}, h('strong', { textContent: q.rider }), h('span', { className: 'muted', textContent: `${status[q.status] || q.status} · ${q.chip_in ? `$${q.chip_in} chip-in` : 'no chip-in'}` }))),
      q.status === 'pending' ? h('div', { className: 'row' }, button('Accept', async () => {
          if (confirm(q.chip_in ? `You are accepting a ride with a $${q.chip_in} chip-in toward costs. You will collect it directly from the rider.` : 'You are accepting a ride with no chip-in.')) await act('respond_request', { p_request: q.id, p_accept: true })();
        }, 'primary'),
        button('Decline', act('respond_request', { p_request: q.id, p_accept: false }), 'secondary')) : null,
      safetyLinks(q.rider_id, q.rider)))
      : h('p', { className: 'muted', textContent: "No one has asked yet. You'll get an email when they do." }),
    button('Cancel this ride', async () => { if (confirm('Cancel this ride and tell your riders?')) await act('cancel_ride', { p_ride: r.id })(); }, 'link'));
}
async function tripsView() {
  const mine = await call('my_activity');
  const needs = mine.needs || [];
  if (!mine.riding.length && !mine.driving.length && !needs.length) return h('div', { className: 'card' }, h('strong', { textContent: 'Nothing planned yet.' }),
    button('Find a ride home', () => go('ride'), 'primary'), button('Offer a ride', () => go('drive'), 'secondary'));
  return [
    needs.length ? [h('h2', { textContent: 'Rides you need' }), needs.map(n => h('article', { className: 'card' },
      h('strong', { textContent: `${dayLabel(n.ride_date)} · ${clock(n.train)} train` }),
      h('div', { className: 'who' }, h('div', {}, h('strong', { style: 'font-size:20px', textContent: 'Waiting for a driver' }),
        h('span', { className: 'muted', textContent: `Toward ${n.neighborhood} · ${n.chip_in ? `$${n.chip_in} chip-in` : 'no chip-in'}. Drivers were emailed. You'll get an email if someone takes you.` }))),
      backup(), button('I no longer need this', act('cancel_need', { p_need: n.id }), 'secondary')))] : null,
    mine.riding.length ? [h('h2', { textContent: 'Rides you asked for' }), mine.riding.map(ridingCard)] : null,
    mine.driving.length ? [h('h2', { textContent: "Rides you're giving" }), mine.driving.map(drivingCard)] : null];
}

// ---- Profile ----
function shrink(file) {  // 200px square JPEG, small enough to store with the profile
  return new Promise((ok, no) => {
    const img = new Image();
    img.onload = () => { const c = h('canvas', { width: 200, height: 200 }), s = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 200, 200); ok(c.toDataURL('image/jpeg', 0.8)); };
    img.onerror = () => no(new Error('That file is not a picture'));
    img.src = URL.createObjectURL(file);
  });
}
function profileView() {
  let photo = me?.photo || '';
  const f = (id, label, value = '') => { const i = h('input', { id, value: value || '' }); return [h('label', { htmlFor: id, textContent: label }), i]; };
  const [l1, name] = f('name', 'First name', me?.name), [l2, hood] = f('hood', 'Neighborhood (never your address)', me?.neighborhood);
  const [l3, car] = f('car', 'Car color and make', me?.car), [l4, plate] = f('plate', 'License plate', me?.plate);
  const file = h('input', { id: 'photo', type: 'file', accept: 'image/*', onchange: e => run(async () => { if (e.target.files[0]) photo = await shrink(e.target.files[0]); }) });
  const adult = h('input', { type: 'checkbox', checked: !!me });
  const terms = h('input', { type: 'checkbox', checked: !!me?.terms_accepted_at });
  const [l5, zelle] = f('zelle', 'Zelle (phone or email)', me?.pay_zelle), [l6, venmo] = f('venmo', 'Venmo username', me?.pay_venmo);
  const [l7, cashapp] = f('cashapp', 'Cash App $cashtag', me?.pay_cashapp), [l8, apple] = f('apple', 'Apple Cash (phone number)', me?.pay_apple);
  const cash = h('input', { type: 'checkbox', checked: me?.pay_cash ?? true });
  const domain = (me?.email || '').split('@')[1]?.toLowerCase() || '';
  const personal = !domain || PERSONAL_EMAIL.includes(domain);
  const onlyWork = h('input', { type: 'checkbox', checked: !!me?.only_workplace, disabled: personal && !me?.only_workplace });
  const onlyKnown = h('input', { type: 'checkbox', checked: !!me?.only_known });
  const onlyWomen = h('input', { type: 'checkbox', checked: !!me?.only_women, disabled: !me?.woman_nb });
  const womanNb = h('input', { type: 'checkbox', checked: !!me?.woman_nb, onchange: e => { onlyWomen.disabled = !e.target.checked; if (!e.target.checked) onlyWomen.checked = false; } });
  const [l0, invite] = f('invite', 'Invite code', '');
  return [h('div', { className: 'card', style: 'gap:0' },
      me ? null : [l0, invite, h('p', { className: 'muted', textContent: 'Ask a member for the code. It keeps the group to Pelham commuters.' })],
      l1, name, l2, hood, h('label', { htmlFor: 'photo', textContent: 'Photo of you' }), file,
      h('h2', { textContent: 'Only if you drive', style: 'margin-top:24px' }), l3, car, l4, plate,
      h('h2', { textContent: 'How riders can send your chip-in', style: 'margin-top:24px' }),
      h('p', { className: 'muted', textContent: 'Optional. Only riders you accept see these. Riders send it themselves; the app never handles money.' }),
      l5, zelle, l6, venmo, l7, cashapp, l8, apple,
      h('label', { className: 'check' }, cash, 'Cash is fine'),
      me ? [h('h2', { textContent: 'Who I ride with', style: 'margin-top:24px' }),
        h('p', { className: 'muted', textContent: 'Optional. These work both ways: people you rule out also stop seeing you. Turning them on means fewer rides to pick from.' }),
        h('label', { className: 'check' }, onlyWork, domain && !personal ? `Only people with an @${domain} email (same workplace)` : 'Only people from my workplace'),
        personal ? h('p', { className: 'muted', style: 'margin:0 0 8px 32px', textContent: `You signed in with ${domain ? 'a personal email (@' + domain + ')' : 'a personal email'}. Sign in with your work email to use this.` }) : null,
        h('label', { className: 'check' }, onlyKnown, "Only people I've already shared a ride with"),
        h('p', { className: 'muted', style: 'margin:0 0 8px 32px', textContent: "Best once you have a few regulars. New members won't see you, and you won't see them." }),
        h('label', { className: 'check' }, womanNb, "I'm a woman or non-binary person (optional)"),
        h('label', { className: 'check' }, onlyWomen, 'Only ride with women and non-binary people'),
        h('p', { className: 'chip-warn', style: 'margin:0 0 8px 32px', textContent: 'Nobody checks this. Anyone can tick the box above. Still check the plate, and share your ride with someone you trust. It works best together with "same workplace" or "people I\'ve shared a ride with".' })] : null,
      h('h2', { textContent: 'Agreement', style: 'margin-top:24px' }),
      h('label', { className: 'check' }, adult, 'I am 18 or older'),
      h('label', { className: 'check', style: 'margin-top:4px' }, terms, 'I agree to the Terms of Use'),
      button('Read the Terms of Use', () => showTerms(() => run(render)), 'link'),
      h('p', { className: 'muted', style: 'margin:4px 0 16px', textContent: 'Nobody checks licenses, insurance or cars, and nobody approves members. You decide who you ride with.' }),
      button('Save', async () => { await call('save_profile', { p_name: name.value, p_neighborhood: hood.value, p_car: car.value, p_plate: plate.value, p_photo: photo, p_adult: adult.checked, p_terms: terms.checked, p_invite: invite.value });
        await call('save_pay', { p_zelle: zelle.value, p_venmo: venmo.value, p_cashapp: cashapp.value, p_apple: apple.value, p_cash: cash.checked });
        if (me) await call('save_who', { p_only_workplace: onlyWork.checked, p_only_known: onlyKnown.checked, p_woman_nb: womanNb.checked, p_only_women: onlyWomen.checked }); await start(); }, 'primary')),
    DEMO ? null : button('Sign out', async () => { await signOut(); location.reload(); }, 'link')];
}

// ---- Terms of Use ----
// shortcut: wording is the owner's draft, not yet lawyer-reviewed; change TERMS_DATE whenever the text changes.
const TERMS_DATE = 'December 8, 2026';
const TERMS = [
  ['', ['By using this site or joining the group, you agree to these terms.']],
  ['1. What this is', ['Pelham Ride Home is a simple matching tool for people who already commute through Pelham Metro-North station. It lets members, who join with an invite code, post that they can offer a seat or need a ride home on weekday evenings.',
    'The organizer and the site do not provide rides, drivers, vehicles, or transportation of any kind. They only help members find each other. Every ride is a private arrangement between the people involved.']],
  ['2. No screening or approval of safety', ['The organizer does not check driver\u2019s licenses, insurance, vehicle condition, driving records, or anything else related to safety. Membership means only that the person had the invite code. No one reviews or approves members.',
    'The optional \u201cWho I ride with\u201d settings only filter who you are matched with. They are not safety checks. In particular, \u201cI\u2019m a woman or non-binary person\u201d is self-described by each member and is never verified; anyone can select it. A work email only shows that someone can receive mail at that address. Using these settings does not make any member safe or trustworthy.',
    'You are solely responsible for deciding whether to offer or accept a ride with any other member. You must make your own judgment.']],
  ['3. Shared-expense chip-in only', ['Any money that changes hands is a voluntary chip-in toward the driver\u2019s actual costs (gas, wear and tear). It is paid directly between members. The site and organizer never handle money.',
    'This is not a fare, not a service fee, and not payment for transportation. Drivers are not driving for profit.']],
  ['4. You assume all risk', ['Meeting other members, getting into a car, and riding with them involves risks of injury, death, property damage, delay, and other loss. You use the matching tool and any resulting rides entirely at your own risk.',
    'The organizer, the site, and anyone who helped create them are not responsible for any of those risks or for anything that happens before, during, or after a ride.']],
  ['5. Insurance is the driver\u2019s problem', ['Drivers must have their own personal auto insurance that covers occasional shared-expense carpooling. Passengers should confirm this with the driver. The organizer does not verify insurance and is not responsible if coverage is denied.']],
  ['6. No liability', ['To the maximum extent allowed by law, the organizer, the site, and their helpers have no liability for any injury, damage, loss, or claim arising from use of the matching tool or any ride arranged through it.',
    'This includes claims based on negligence, even if the organizer was told about the possibility of harm.']],
  ['7. You release the organizer', ['You release and forever discharge the organizer and the site from any and all claims related to rides, meetings, or use of the matching tool, whether known or unknown.']],
  ['8. Age and rules', ['You must be 18 or older. Rides are limited to weekday evenings for people coming off trains at Pelham. Neighborhood drop-offs only; no exact home addresses are shared through the site.']],
  ['9. Changes and ending access', ['The organizer can change these terms at any time. Continued use means you accept the current terms.']],
];
function showTerms(back) {
  $('title').textContent = 'Terms of Use'; $('sub').textContent = `Last updated: ${TERMS_DATE}`;
  window.scrollTo(0, 0);
  view.replaceChildren(h('article', { className: 'card terms' }, TERMS.map(([head, paras]) => [head ? h('h2', { textContent: head }) : null, paras.map(p => h('p', { textContent: p }))])),
    button('Back', back, 'secondary'));
}

// ---- Screens and tabs ----
const views = {
  ride: { tab: 'Get a ride', icon: 'car', title: 'Need a ride home?', sub: 'Trains arriving 4:30–10:15 PM · suggested $3 chip-in, paid to your driver', show: rideView },
  drive: { tab: 'Give a ride', icon: 'plus', title: 'Give a neighbor a ride', sub: 'Riders choose a chip-in toward costs before you accept, paid to you directly.', show: driveView },
  trips: { tab: 'My rides', icon: 'list', title: 'My rides', sub: 'Rides you asked for and rides you offered.', show: tripsView },
  me: { title: 'Your profile', sub: 'Only members see your name, photo and car.', show: profileView },
};
async function render() {
  me = await call('my_profile');
  const active = me?.status === 'approved';
  const names = active ? ['ride', 'drive', 'trips'] : [];
  if (!active || (!names.includes(tab) && tab !== 'me')) tab = active ? names[0] : 'me';
  const v = views[tab];
  $('title').textContent = v.title; $('sub').textContent = v.sub;
  const meBtn = $('meBtn');
  meBtn.hidden = !me; meBtn.ariaLabel = 'Your profile'; meBtn.ariaCurrent = tab === 'me' ? 'page' : null;
  meBtn.replaceChildren(me?.photo ? h('img', { src: me.photo, alt: '' }) : (me?.name || '?')[0]);
  meBtn.onclick = () => go('me');
  tabs.replaceChildren(...names.map(n => h('button', { type: 'button', ariaCurrent: n === tab ? 'page' : null, onclick: () => go(n) }, icon(views[n].icon), views[n].tab)));
  const content = [await v.show()].flat(3).filter(Boolean);
  const waiting = me && !active ? h('div', { className: 'card' }, 'This membership is no longer active.') : null;
  view.replaceChildren(...[waiting, ...content].filter(Boolean));
}
async function start() {
  if (DEMO) $('banner').textContent = 'Preview with sample people. Nothing is saved or sent.';
  if (!(await signedIn())) {
    $('title').textContent = 'Welcome'; $('sub').textContent = 'Rides home from Pelham station for commuters with an invite code.';
    const email = h('input', { id: 'email', type: 'email', autocomplete: 'email', placeholder: 'you@example.com' });
    view.replaceChildren(h('div', { className: 'card', style: 'gap:0' }, h('label', { htmlFor: 'email', textContent: 'Your email', style: 'margin-top:0' }), email, h('p', { style: 'margin:8px 0 16px', className: 'muted', textContent: "We'll email you a link. No password needed." }),
      button('Email me a sign-in link', async () => { await signIn(email.value); view.replaceChildren(h('div', { className: 'card' }, h('strong', { textContent: 'Check your email for the link.' }))); }, 'primary'),
      button('Read the Terms of Use', () => showTerms(() => run(start)), 'link')));
    return;
  }
  await render();
}
run(start);
