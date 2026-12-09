create table members (
  id uuid primary key,
  email text not null,
  name text not null,
  neighborhood text not null,
  car text not null default '',
  plate text not null default '',
  photo text not null default '',
  adult boolean not null,
  status text not null default 'approved' check (status in ('approved','removed')),  -- no one approves members; 'removed' only by hand in an emergency
  terms_accepted_at timestamptz not null,
  -- How a driver likes to receive chip-ins. Shown only to riders they accept; the app never moves money.
  pay_zelle text not null default '', pay_venmo text not null default '', pay_cashapp text not null default '', pay_apple text not null default '',
  pay_cash boolean not null default true,
  -- Optional limits on who this member is matched with. Both apply in both directions.
  only_workplace boolean not null default false,  -- only people whose sign-in email has the same work domain
  only_known boolean not null default false,      -- only people they've already shared a ride with
  woman_nb boolean not null default false,        -- self-described: woman or non-binary. Nobody checks this.
  only_women boolean not null default false       -- only people who described themselves as women or non-binary
);
create table rides (
  id bigint generated always as identity primary key,
  driver_id uuid not null references members,
  ride_date date not null,
  train time not null,
  neighborhood text not null,
  seats int not null check (seats between 1 and 6),
  cancelled boolean not null default false,
  unique (driver_id, ride_date, train)
);
create table requests (
  id bigint generated always as identity primary key,
  ride_id bigint not null references rides,
  rider_id uuid not null references members,
  status text not null default 'pending' check (status in ('pending','accepted','declined','cancelled')),
  chip_in int not null default 3 check (chip_in between 0 and 10),  -- whole dollars toward gas; the app never handles the money
  unique (ride_id, rider_id)
);
-- A rider saying "I need a ride off this train". A driver can fill it, which makes an accepted seat on their ride.
create table needs (
  id bigint generated always as identity primary key,
  rider_id uuid not null references members,
  ride_date date not null,
  train time not null,
  neighborhood text not null,
  chip_in int not null default 3 check (chip_in between 0 and 10),
  cancelled boolean not null default false,
  filled_by uuid references members,
  unique (rider_id, ride_date, train)
);
create table blocks (blocker uuid references members, blocked uuid references members, primary key (blocker, blocked));
-- The one invite code new members must enter. Set it in the SQL editor: update settings set invite_code = '...';
create table settings (invite_code text not null);
insert into settings values ('');
create table outbox (id bigint generated always as identity primary key, to_email text not null, subject text not null, body text not null, sent_at timestamptz);

alter table members enable row level security;
alter table rides enable row level security;
alter table requests enable row level security;
alter table blocks enable row level security;
alter table needs enable row level security;
alter table outbox enable row level security;
alter table settings enable row level security;

create function ny_today() returns date language sql stable as $$ select (now() at time zone 'America/New_York')::date $$;

create function require_member() returns members language plpgsql security definer set search_path = public as $$
declare m members;
begin
  select * into m from members where id = auth.uid() and status = 'approved';
  if not found then raise exception 'Finish your profile first'; end if;
  return m;
end $$;

create function is_blocked(a uuid, b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a)) $$;
create function email_domain(e text) returns text language sql immutable as $$ select lower(split_part(e, '@', 2)) $$;
-- Personal email services: sharing one says nothing about a shared workplace.
create function is_public_domain(d text) returns boolean language sql immutable as $$
  select d = any(array['gmail.com','googlemail.com','yahoo.com','ymail.com','hotmail.com','outlook.com','live.com','msn.com',
    'icloud.com','me.com','mac.com','aol.com','protonmail.com','proton.me','verizon.net','optonline.net','optimum.net','comcast.net','att.net']) $$;
create function rode_together(a uuid, b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from requests q join rides r on r.id = q.ride_id
    where q.status = 'accepted' and not r.cancelled and r.ride_date < ny_today()
      and ((q.rider_id = a and r.driver_id = b) or (q.rider_id = b and r.driver_id = a))) $$;
-- Can these two be matched? Not if either blocked the other, or either one's "who I ride with" settings rule the other out.
create function can_pair(a uuid, b uuid) returns boolean language sql stable security definer set search_path = public as $$
  select not is_blocked(a, b) and not exists (
    select 1 from members x join members y on y.id = case when x.id = a then b else a end
    where x.id in (a, b)
      and ((x.only_workplace and (email_domain(x.email) <> email_domain(y.email) or is_public_domain(email_domain(x.email))))
        or (x.only_known and not rode_together(a, b))
        or (x.only_women and not y.woman_nb))) $$;

create function notify(who uuid, subject text, body text) returns void language sql security definer set search_path = public as $$
  insert into outbox (to_email, subject, body) select email, subject, body from members where id = who $$;

create function save_profile(p_name text, p_neighborhood text, p_car text, p_plate text, p_photo text, p_adult boolean, p_terms boolean, p_invite text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not coalesce(p_adult, false) then raise exception 'Members must be 18 or older'; end if;
  if not coalesce(p_terms, false) then raise exception 'Please agree to the Terms of Use'; end if;
  if trim(coalesce(p_name,'')) = '' or trim(coalesce(p_neighborhood,'')) = '' then raise exception 'Name and neighborhood are required'; end if;
  if length(coalesce(p_photo,'')) > 200000 or (coalesce(p_photo,'') <> '' and p_photo not like 'data:image/%') then raise exception 'Photo is too large or not an image'; end if;
  if not exists (select 1 from members where id = auth.uid())
     and not exists (select 1 from settings where invite_code <> '' and lower(invite_code) = lower(trim(coalesce(p_invite,'')))) then
    raise exception 'That invite code is not right'; end if;
  insert into members (id, email, name, neighborhood, car, plate, photo, adult, terms_accepted_at)
  values (auth.uid(), auth.jwt() ->> 'email', trim(p_name), trim(p_neighborhood), trim(coalesce(p_car,'')), upper(trim(coalesce(p_plate,''))), coalesce(p_photo,''), true, now())
  on conflict (id) do update set
    name = excluded.name, neighborhood = excluded.neighborhood, car = excluded.car, plate = excluded.plate, photo = excluded.photo,
    terms_accepted_at = excluded.terms_accepted_at;
end $$;

create function save_pay(p_zelle text, p_venmo text, p_cashapp text, p_apple text, p_cash boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if greatest(length(coalesce(p_zelle,'')), length(coalesce(p_venmo,'')), length(coalesce(p_cashapp,'')), length(coalesce(p_apple,''))) > 60 then
    raise exception 'Payment details are too long'; end if;
  update members set pay_zelle = trim(coalesce(p_zelle,'')), pay_venmo = ltrim(trim(coalesce(p_venmo,'')), '@'),
    pay_cashapp = ltrim(trim(coalesce(p_cashapp,'')), '$'), pay_apple = trim(coalesce(p_apple,'')), pay_cash = coalesce(p_cash, true)
   where id = auth.uid();
  if not found then raise exception 'Save your profile first'; end if;
end $$;

create function save_who(p_only_workplace boolean, p_only_known boolean, p_woman_nb boolean default false, p_only_women boolean default false)
returns void language plpgsql security definer set search_path = public as $$
declare m members := require_member();
begin
  if p_only_women and not coalesce(p_woman_nb, false) then
    raise exception '"Only ride with women and non-binary people" is for members who describe themselves that way'; end if;
  if p_only_workplace and is_public_domain(email_domain(m.email)) then
    raise exception 'To use "same workplace only", sign in with your work email, not %', email_domain(m.email); end if;
  update members set only_workplace = coalesce(p_only_workplace, false), only_known = coalesce(p_only_known, false),
    woman_nb = coalesce(p_woman_nb, false), only_women = coalesce(p_only_women, false) where id = m.id;
end $$;
create function my_profile() returns json language sql stable security definer set search_path = public as $$
  select row_to_json(m) from members m where id = auth.uid() $$;

create function check_trip(p_date date, p_train time, p_neighborhood text) returns void language plpgsql as $$
begin
  if p_date < ny_today() or extract(isodow from p_date) > 5 then raise exception 'Pick a weekday, today or later'; end if;
  if p_train < '16:30' or p_train > '22:15' then raise exception 'Trains must arrive between 4:30 and 10:15 PM'; end if;
  if trim(coalesce(p_neighborhood,'')) = '' then raise exception 'Neighborhood is required'; end if;
end $$;

create function post_ride(p_date date, p_train time, p_neighborhood text, p_seats int)
returns bigint language plpgsql security definer set search_path = public as $$
declare m members := require_member(); new_id bigint;
begin
  if m.car = '' or m.plate = '' then raise exception 'Add your car and plate to your profile first'; end if;
  perform check_trip(p_date, p_train, p_neighborhood);
  insert into rides (driver_id, ride_date, train, neighborhood, seats) values (m.id, p_date, p_train, trim(p_neighborhood), p_seats)
  on conflict (driver_id, ride_date, train) do update set neighborhood = excluded.neighborhood, seats = excluded.seats, cancelled = false
    where rides.cancelled
  returning id into new_id;
  if new_id is null then raise exception 'You already posted that train'; end if;
  return new_id;
end $$;

create function list_rides(p_date date) returns json language plpgsql security definer set search_path = public as $$
declare m members := require_member();
begin
  return (select coalesce(json_agg(x order by x.train), '[]') from (
    select r.id, r.train, r.neighborhood, d.id as driver_id, d.name as driver, d.car, d.plate, d.photo,
      r.seats - (select count(*) from requests q where q.ride_id = r.id and q.status = 'accepted') as seats_left,
      (select q.status from requests q where q.ride_id = r.id and q.rider_id = m.id) as my_status
    from rides r join members d on d.id = r.driver_id
    where r.ride_date = p_date and not r.cancelled and d.status = 'approved' and d.plate <> ''
      and d.id <> m.id and can_pair(m.id, d.id)
  ) x);
end $$;

create function request_seat(p_ride bigint, p_chip_in int default 3) returns void language plpgsql security definer set search_path = public as $$
declare m members := require_member(); r rides; d members; taken int;
begin
  select * into r from rides where id = p_ride for update;
  if not found or r.cancelled or r.ride_date < ny_today() then raise exception 'That ride is no longer available'; end if;
  select * into d from members where id = r.driver_id;
  if d.status <> 'approved' or d.plate = '' or not can_pair(m.id, d.id) then raise exception 'That ride is no longer available'; end if;
  if d.id = m.id then raise exception 'This is your own ride'; end if;
  if p_chip_in is null or p_chip_in not between 0 and 10 then raise exception 'Chip-in must be between $0 and $10'; end if;
  select count(*) into taken from requests where ride_id = r.id and status = 'accepted';
  if taken >= r.seats then raise exception 'No seats left'; end if;
  insert into requests (ride_id, rider_id, chip_in) values (r.id, m.id, p_chip_in)
  on conflict (ride_id, rider_id) do update set status = 'pending', chip_in = excluded.chip_in where requests.status = 'cancelled';
  if not found then raise exception 'You already asked for this ride'; end if;
  perform notify(d.id, 'Someone asked for a seat', m.name || ' asked for a seat on your ' || to_char(r.train, 'FMHH12:MI') || ' ride, with a $' || p_chip_in || ' chip-in toward costs. Open the app to accept or decline.');
end $$;

create function respond_request(p_request bigint, p_accept boolean) returns void language plpgsql security definer set search_path = public as $$
declare m members := require_member(); q requests; r rides; taken int;
begin
  select * into q from requests where id = p_request;
  select * into r from rides where id = q.ride_id for update;
  if r.driver_id is distinct from m.id then raise exception 'Not your ride'; end if;
  select * into q from requests where id = p_request;
  if r.cancelled or q.status <> 'pending' then raise exception 'That request is no longer waiting'; end if;
  if p_accept then
    if m.car = '' or m.plate = '' then raise exception 'Add your car and plate to your profile first'; end if;
    if not exists (select 1 from members where id = q.rider_id and status = 'approved') or not can_pair(m.id, q.rider_id) then raise exception 'That rider is not available'; end if;
    select count(*) into taken from requests where ride_id = r.id and status = 'accepted';
    if taken >= r.seats then raise exception 'No seats left'; end if;
  end if;
  update requests set status = case when p_accept then 'accepted' else 'declined' end where id = q.id;
  perform notify(q.rider_id,
    case when p_accept then 'Your ride is confirmed' else 'Your ride request was declined' end,
    case when p_accept then m.name || ' will take you home. Car: ' || m.car || ', plate ' || m.plate || '. Check the plate before you get in. Your chip-in: $' || q.chip_in || ', paid directly to the driver. Not a fare.'
    else 'Please check the app for another ride, or use the Bee-Line bus (914-813-7777) or a local taxi.' end);
end $$;

create function cancel_ride(p_ride bigint) returns void language plpgsql security definer set search_path = public as $$
declare m members := require_member(); r rides;
begin
  select * into r from rides where id = p_ride and driver_id = m.id and not cancelled for update;
  if not found then raise exception 'Ride not found'; end if;
  update rides set cancelled = true where id = r.id;
  perform notify(rider_id, 'Your ride was cancelled', m.name || ' cancelled the ride on ' || to_char(r.ride_date, 'Mon FMDD') || '. Please check the app for another, or use the Bee-Line bus (914-813-7777) or a local taxi.')
    from requests where ride_id = r.id and status in ('pending','accepted');
  update requests set status = 'cancelled' where ride_id = r.id;
end $$;

create function cancel_request(p_request bigint) returns void language plpgsql security definer set search_path = public as $$
declare m members := require_member(); q requests;
begin
  update requests set status = 'cancelled' where id = p_request and rider_id = m.id and status in ('pending','accepted') returning * into q;
  if not found then raise exception 'Request not found'; end if;
  perform notify(driver_id, 'A rider cancelled', m.name || ' no longer needs a seat.') from rides where id = q.ride_id;
end $$;

create function post_need(p_date date, p_train time, p_neighborhood text, p_chip_in int default 3)
returns bigint language plpgsql security definer set search_path = public as $$
declare m members := require_member(); new_id bigint;
begin
  perform check_trip(p_date, p_train, p_neighborhood);
  if p_chip_in is null or p_chip_in not between 0 and 10 then raise exception 'Chip-in must be between $0 and $10'; end if;
  insert into needs (rider_id, ride_date, train, neighborhood, chip_in) values (m.id, p_date, p_train, trim(p_neighborhood), p_chip_in)
  on conflict (rider_id, ride_date, train) do update set neighborhood = excluded.neighborhood, chip_in = excluded.chip_in, cancelled = false, filled_by = null
    where needs.cancelled
  returning id into new_id;
  if new_id is null then raise exception 'You already posted that you need this train'; end if;
  perform notify(d.id, 'A neighbor needs a ride home',
    m.name || ' needs a ride off the ' || to_char(p_train, 'FMHH12:MI') || ' train on ' || to_char(p_date, 'Dy Mon FMDD') || ', toward ' || trim(p_neighborhood)
    || ', with a $' || p_chip_in || ' chip-in toward costs. Open the app if you can take them.')
    from members d where d.status = 'approved' and d.plate <> '' and d.id <> m.id and can_pair(m.id, d.id);
  return new_id;
end $$;

create function list_needs(p_date date) returns json language plpgsql security definer set search_path = public as $$
declare m members := require_member();
begin
  return (select coalesce(json_agg(x order by x.train), '[]') from (
    select n.id, n.train, n.neighborhood, n.chip_in, p.id as rider_id, p.name as rider, p.photo
    from needs n join members p on p.id = n.rider_id
    where n.ride_date = p_date and not n.cancelled and n.filled_by is null and p.status = 'approved'
      and p.id <> m.id and can_pair(m.id, p.id)
  ) x);
end $$;

create function cancel_need(p_need bigint) returns void language plpgsql security definer set search_path = public as $$
declare m members := require_member();
begin
  update needs set cancelled = true where id = p_need and rider_id = m.id and filled_by is null and not cancelled;
  if not found then raise exception 'Request not found'; end if;
end $$;

-- A driver takes a posted need: the rider gets an accepted seat on the driver's ride for that train, at the rider's chip-in.
create function fill_need(p_need bigint) returns void language plpgsql security definer set search_path = public as $$
declare m members := require_member(); n needs; p members; r rides; taken int;
begin
  if m.car = '' or m.plate = '' then raise exception 'Add your car and plate to your profile first'; end if;
  select * into n from needs where id = p_need for update;
  if not found or n.cancelled or n.filled_by is not null or n.ride_date < ny_today() then raise exception 'Someone already took this, or it was cancelled'; end if;
  if n.rider_id = m.id then raise exception 'This is your own request'; end if;
  select * into p from members where id = n.rider_id;
  if p.status <> 'approved' or not can_pair(m.id, p.id) then raise exception 'That rider is not available'; end if;
  select * into r from rides where driver_id = m.id and ride_date = n.ride_date and train = n.train for update;
  if not found then
    insert into rides (driver_id, ride_date, train, neighborhood, seats) values (m.id, n.ride_date, n.train, n.neighborhood, 1) returning * into r;
  elsif r.cancelled then
    update rides set cancelled = false, seats = 1, neighborhood = n.neighborhood where id = r.id;
  else
    select count(*) into taken from requests where ride_id = r.id and status = 'accepted';
    if taken >= r.seats then raise exception 'Your ride on that train is already full'; end if;
  end if;
  insert into requests (ride_id, rider_id, chip_in, status) values (r.id, p.id, n.chip_in, 'accepted')
  on conflict (ride_id, rider_id) do update set status = 'accepted', chip_in = excluded.chip_in;
  update needs set filled_by = m.id where id = n.id;
  perform notify(p.id, 'Your ride is confirmed',
    m.name || ' will take you home. Car: ' || m.car || ', plate ' || m.plate || '. Check the plate before you get in. Your chip-in: $' || n.chip_in || ', paid directly to the driver. Not a fare.');
end $$;

create function my_activity() returns json language plpgsql security definer set search_path = public as $$
declare m members := require_member();
begin
  return json_build_object(
    'driving', (select coalesce(json_agg(x order by x.ride_date, x.train), '[]') from (
      select r.id, r.ride_date, r.train, r.neighborhood, r.seats,
        (select coalesce(json_agg(json_build_object('id', q.id, 'rider_id', p.id, 'rider', p.name, 'photo', p.photo, 'status', q.status, 'chip_in', q.chip_in) order by q.id), '[]')
           from requests q join members p on p.id = q.rider_id
           where q.ride_id = r.id and q.status in ('pending','accepted') and p.status = 'approved' and not is_blocked(m.id, p.id)) as requests
      from rides r where r.driver_id = m.id and not r.cancelled and r.ride_date >= ny_today()) x),
    'riding', (select coalesce(json_agg(x order by x.ride_date, x.train), '[]') from (
      select q.id, q.status, q.chip_in, r.ride_date, r.train, d.id as driver_id, d.name as driver, d.car, d.plate,
        (d.status = 'approved' and d.plate <> '') as driver_ok,
        case when q.status = 'accepted' then json_build_object('zelle', d.pay_zelle, 'venmo', d.pay_venmo, 'cashapp', d.pay_cashapp, 'apple', d.pay_apple, 'cash', d.pay_cash) end as pay
      from requests q join rides r on r.id = q.ride_id join members d on d.id = r.driver_id
      where q.rider_id = m.id and q.status <> 'cancelled' and r.ride_date >= ny_today() and not is_blocked(m.id, d.id)) x),
    'needs', (select coalesce(json_agg(x order by x.ride_date, x.train), '[]') from (
      select n.id, n.ride_date, n.train, n.neighborhood, n.chip_in from needs n
      where n.rider_id = m.id and not n.cancelled and n.filled_by is null and n.ride_date >= ny_today()) x));
end $$;

create function block_member(p_other uuid) returns void language plpgsql security definer set search_path = public as $$
declare m members := require_member();
begin
  insert into blocks values (m.id, p_other) on conflict do nothing;
  update requests q set status = 'cancelled' from rides r
   where r.id = q.ride_id and ((r.driver_id = m.id and q.rider_id = p_other) or (r.driver_id = p_other and q.rider_id = m.id))
     and q.status in ('pending','accepted') and r.ride_date >= ny_today();
  if found then
    perform notify(p_other, 'A ride was cancelled', 'One of your upcoming rides was cancelled. Please check the app, or use the Bee-Line bus (914-813-7777) or a local taxi.');
  end if;
end $$;

-- Clients may call only the app functions, never the helpers.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function save_profile(text,text,text,text,text,boolean,boolean,text), save_pay(text,text,text,text,boolean), my_profile(), post_ride(date,time,text,int), list_rides(date),
  request_seat(bigint,int), respond_request(bigint,boolean), cancel_ride(bigint), cancel_request(bigint), my_activity(),
  block_member(uuid), save_who(boolean,boolean,boolean,boolean), post_need(date,time,text,int), list_needs(date), cancel_need(bigint), fill_need(bigint) to authenticated;
