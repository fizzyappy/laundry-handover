-- Laundry Handover: database setup
-- Paste this whole file into Supabase > SQL Editor > New query, then Run.
-- Safe to run once on a fresh project. Then run supabase/migrations/*.sql in order.


-- ---------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------

create table public.shops (
  id          uuid primary key default gen_random_uuid(),
  owner       uuid not null default auth.uid(),
  name        text not null check (char_length(name) between 1 and 80),
  is_demo     boolean not null default false,
  created_at  timestamptz not null default now()
);
create unique index shops_one_per_owner on public.shops(owner);

create table public.customers (
  id          uuid primary key default gen_random_uuid(),
  shop_id     uuid not null references public.shops(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  room        text check (room is null or char_length(room) <= 20),
  phone       text not null check (phone ~ '^[6-9][0-9]{9}$'),
  created_at  timestamptz not null default now()
);
create unique index customers_phone_per_shop on public.customers(shop_id, phone);

create table public.orders (
  id              uuid primary key default gen_random_uuid(),
  shop_id         uuid not null references public.shops(id) on delete cascade,
  customer_id     uuid not null references public.customers(id),
  tag             int  not null check (tag between 1 and 9999),
  status          text not null default 'received' check (status in ('received','ready','collected')),
  expected_date   date,
  created_at      timestamptz not null default now(),
  sent_at         timestamptz,
  ready_at        timestamptz,
  collected_at    timestamptz,
  returned_count  int check (returned_count is null or returned_count >= 0),
  mismatch        boolean not null default false,
  receipt_code    text not null unique default replace(gen_random_uuid()::text, '-', ''),
  customer_ack       text check (customer_ack in ('ok','issue')),
  customer_ack_note  text check (customer_ack_note is null or char_length(customer_ack_note) <= 500),
  customer_ack_at    timestamptz
);
-- A tag number can only be on one open (not yet collected) order per shop.
create unique index orders_open_tag_unique on public.orders(shop_id, tag) where status <> 'collected';
create index orders_shop_status on public.orders(shop_id, status);

create table public.order_items (
  id        uuid primary key default gen_random_uuid(),
  order_id  uuid not null references public.orders(id) on delete cascade,
  kind      text not null check (kind in ('shirt','pant','saree','bedsheet','other')),
  qty       int  not null check (qty between 1 and 99),
  damaged   int  not null default 0 check (damaged >= 0),
  check (damaged <= qty)
);

create table public.order_photos (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete cascade,
  url         text not null,
  kind        text not null check (kind in ('bundle','damage')),
  item_kind   text check (item_kind in ('shirt','pant','saree','bedsheet','other')),
  created_at  timestamptz not null default now()
);

create table public.order_notes (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete cascade,
  body        text not null check (char_length(body) between 1 and 500),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------

create or replace function public.my_shop_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from public.shops where owner = auth.uid()
$$;

create or replace function public.is_seeding() returns boolean
language sql stable as $$
  select coalesce(current_setting('app.seeding', true), '') = 'on'
$$;

-- ---------------------------------------------------------------
-- Rules enforced by the database (not just the app)
-- ---------------------------------------------------------------

-- Server time: timestamps always come from the server clock.
create or replace function public.orders_before_insert() returns trigger
language plpgsql as $$
begin
  if not public.is_seeding() then
    new.created_at := now();
    new.sent_at := null;      -- an order is sent only via send_order / create_order
    new.ready_at := null;
    new.collected_at := null;
    new.status := 'received';
    new.customer_ack := null;
    new.customer_ack_note := null;
    new.customer_ack_at := null;
    new.mismatch := false;
    new.returned_count := null;
  end if;
  return new;
end $$;
create trigger orders_before_insert before insert on public.orders
  for each row execute function public.orders_before_insert();

-- Lock + forward-only status.
create or replace function public.orders_before_update() returns trigger
language plpgsql as $$
declare
  rank_old int := array_position(array['received','ready','collected'], old.status);
  rank_new int := array_position(array['received','ready','collected'], new.status);
begin
  if public.is_seeding() then
    return new;
  end if;

  -- Fields that never change after creation.
  if new.id <> old.id or new.shop_id <> old.shop_id or new.created_at <> old.created_at
     or new.receipt_code <> old.receipt_code then
    raise exception 'order identity cannot change' using errcode = 'P0001';
  end if;

  -- Once sent, the handover record is locked.
  if old.sent_at is not null then
    if new.customer_id <> old.customer_id or new.tag <> old.tag
       or new.expected_date is distinct from old.expected_date
       or new.sent_at <> old.sent_at then
      raise exception 'order is locked after the receipt is sent; add a note instead' using errcode = 'P0001';
    end if;
  else
    -- Sending: the only allowed change to sent_at is null -> now().
    if new.sent_at is not null then
      new.sent_at := now();
    end if;
  end if;

  -- Status only moves forward.
  if rank_new < rank_old then
    raise exception 'status can only move forward' using errcode = 'P0001';
  end if;
  if rank_new > rank_old and old.sent_at is null then
    raise exception 'send the receipt before changing status' using errcode = 'P0001';
  end if;
  -- Status timestamps come from the server and never change afterwards.
  new.ready_at := old.ready_at;
  if new.status = 'ready' and old.status = 'received' then
    new.ready_at := now();
  end if;

  if new.status = 'collected' and old.status <> 'collected' then
    new.collected_at := now();
    new.ready_at := coalesce(old.ready_at, now());
    if new.returned_count is null then
      raise exception 'confirm how many items were handed back' using errcode = 'P0001';
    end if;
    new.mismatch := new.returned_count <> (select coalesce(sum(qty),0) from public.order_items where order_id = old.id);
  elsif old.status = 'collected' then
    -- nothing about pickup can be changed afterwards
    new.collected_at := old.collected_at;
    new.returned_count := old.returned_count;
    new.mismatch := old.mismatch;
  else
    new.collected_at := null;
    new.returned_count := null;
    new.mismatch := false;
  end if;

  -- The customer's acknowledgement is written only by ack_receipt().
  if (new.customer_ack is distinct from old.customer_ack
      or new.customer_ack_note is distinct from old.customer_ack_note
      or new.customer_ack_at is distinct from old.customer_ack_at)
     and coalesce(current_setting('app.ack', true), '') <> 'on' then
    raise exception 'only the customer can acknowledge the receipt' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger orders_before_update before update on public.orders
  for each row execute function public.orders_before_update();

-- Items and photos are frozen once the order is sent.
create or replace function public.children_locked() returns trigger
language plpgsql as $$
declare
  oid uuid := coalesce(new.order_id, old.order_id);
begin
  if public.is_seeding() then
    return coalesce(new, old);
  end if;
  if exists (select 1 from public.orders where id = oid and sent_at is not null) then
    raise exception 'order is locked after the receipt is sent; add a note instead' using errcode = 'P0001';
  end if;
  if tg_op = 'UPDATE' and new.order_id <> old.order_id then
    raise exception 'cannot move to another order' using errcode = 'P0001';
  end if;
  return coalesce(new, old);
end $$;
create trigger order_items_locked before insert or update or delete on public.order_items
  for each row execute function public.children_locked();
create trigger order_photos_locked before insert or update or delete on public.order_photos
  for each row execute function public.children_locked();

-- Notes are append-only, timestamped by the server.
create or replace function public.notes_before_insert() returns trigger
language plpgsql as $$
begin
  if not public.is_seeding() then new.created_at := now(); end if;
  return new;
end $$;
create trigger order_notes_before_insert before insert on public.order_notes
  for each row execute function public.notes_before_insert();

-- ---------------------------------------------------------------
-- Row level security: each shop sees only its own data
-- ---------------------------------------------------------------

alter table public.shops        enable row level security;
alter table public.customers    enable row level security;
alter table public.orders       enable row level security;
alter table public.order_items  enable row level security;
alter table public.order_photos enable row level security;
alter table public.order_notes  enable row level security;

create policy shops_own on public.shops
  for all to authenticated
  using (owner = auth.uid())
  with check (owner = auth.uid());

create policy customers_own on public.customers
  for all to authenticated
  using (shop_id in (select public.my_shop_ids()))
  with check (shop_id in (select public.my_shop_ids()));

create policy orders_select on public.orders for select to authenticated
  using (shop_id in (select public.my_shop_ids()));
create policy orders_insert on public.orders for insert to authenticated
  with check (shop_id in (select public.my_shop_ids())
              and customer_id in (select id from public.customers where shop_id = orders.shop_id));
create policy orders_update on public.orders for update to authenticated
  using (shop_id in (select public.my_shop_ids()))
  with check (shop_id in (select public.my_shop_ids()));
-- no delete policy: orders are never deleted by the app

create policy items_own on public.order_items for all to authenticated
  using (order_id in (select id from public.orders where shop_id in (select public.my_shop_ids())))
  with check (order_id in (select id from public.orders where shop_id in (select public.my_shop_ids())));

create policy photos_own on public.order_photos for all to authenticated
  using (order_id in (select id from public.orders where shop_id in (select public.my_shop_ids())))
  with check (order_id in (select id from public.orders where shop_id in (select public.my_shop_ids())));

create policy notes_select on public.order_notes for select to authenticated
  using (order_id in (select id from public.orders where shop_id in (select public.my_shop_ids())));
create policy notes_insert on public.order_notes for insert to authenticated
  with check (order_id in (select id from public.orders where shop_id in (select public.my_shop_ids())));
-- no update/delete policy on notes: append-only

-- ---------------------------------------------------------------
-- Functions the app calls
-- ---------------------------------------------------------------

-- Create and send an order in one step (record locks immediately).
-- p_items:  [{"kind":"shirt","qty":3,"damaged":1}, ...]
-- p_photos: [{"url":"...","kind":"bundle"}, {"url":"...","kind":"damage","item_kind":"shirt"}]
create or replace function public.create_order(
  p_customer_id uuid, p_tag int, p_expected date, p_items jsonb, p_photos jsonb
) returns public.orders
language plpgsql security invoker set search_path = public as $$
declare
  v_shop uuid;
  v_order public.orders;
  it jsonb;
  ph jsonb;
begin
  select id into v_shop from public.shops where owner = auth.uid();
  if v_shop is null then raise exception 'no shop for this user' using errcode = 'P0001'; end if;
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'add at least one item' using errcode = 'P0001';
  end if;
  if not exists (select 1 from jsonb_array_elements(coalesce(p_photos,'[]'::jsonb)) e where e->>'kind' = 'bundle') then
    raise exception 'a bundle photo is required' using errcode = 'P0001';
  end if;

  insert into public.orders(shop_id, customer_id, tag, expected_date)
  values (v_shop, p_customer_id, p_tag, p_expected)
  returning * into v_order;

  for it in select * from jsonb_array_elements(p_items) loop
    if (it->>'qty')::int > 0 then
      insert into public.order_items(order_id, kind, qty, damaged)
      values (v_order.id, it->>'kind', (it->>'qty')::int, coalesce((it->>'damaged')::int, 0));
    end if;
  end loop;
  if not exists (select 1 from public.order_items where order_id = v_order.id) then
    raise exception 'add at least one item' using errcode = 'P0001';
  end if;

  for ph in select * from jsonb_array_elements(p_photos) loop
    insert into public.order_photos(order_id, url, kind, item_kind)
    values (v_order.id, ph->>'url', ph->>'kind', nullif(ph->>'item_kind',''));
  end loop;

  update public.orders set sent_at = now() where id = v_order.id returning * into v_order;
  return v_order;
end $$;

-- Public receipt: anyone with the code sees that one order, nothing else.
create or replace function public.get_receipt(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'shop', s.name,
    'is_demo', s.is_demo,
    'tag', o.tag,
    'status', o.status,
    'expected_date', o.expected_date,
    'created_at', o.created_at,
    'ready_at', o.ready_at,
    'collected_at', o.collected_at,
    'returned_count', o.returned_count,
    'customer_first_name', split_part(c.name, ' ', 1),
    'customer_ack', o.customer_ack,
    'customer_ack_note', o.customer_ack_note,
    'customer_ack_at', o.customer_ack_at,
    'items', coalesce((select jsonb_agg(jsonb_build_object('kind', i.kind, 'qty', i.qty, 'damaged', i.damaged) order by i.kind)
                       from public.order_items i where i.order_id = o.id), '[]'::jsonb),
    'photos', coalesce((select jsonb_agg(jsonb_build_object('url', p.url, 'kind', p.kind, 'item_kind', p.item_kind) order by p.kind, p.created_at)
                        from public.order_photos p where p.order_id = o.id), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('body', n.body, 'created_at', n.created_at) order by n.created_at)
                       from public.order_notes n where n.order_id = o.id), '[]'::jsonb)
  )
  from public.orders o
  join public.shops s on s.id = o.shop_id
  join public.customers c on c.id = o.customer_id
  where o.receipt_code = p_code and o.sent_at is not null
$$;

-- Customer acknowledgement: once only.
create or replace function public.ack_receipt(p_code text, p_ack text, p_note text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_done boolean;
begin
  if p_ack not in ('ok','issue') then raise exception 'bad ack' using errcode = 'P0001'; end if;
  perform set_config('app.ack', 'on', true);
  update public.orders
     set customer_ack = p_ack,
         customer_ack_note = nullif(left(trim(coalesce(p_note,'')), 500), ''),
         customer_ack_at = now()
   where receipt_code = p_code and sent_at is not null and customer_ack is null;
  v_done := found;
  perform set_config('app.ack', 'off', true);
  return v_done;
end $$;

-- Demo: give the signed-in (anonymous) visitor their own shop with sample orders.
create or replace function public.seed_demo_shop() returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_shop uuid;
  c uuid[];
  names text[] := array['Aarav Sharma','Priya Verma','Rohan Gupta','Ananya Singh','Kabir Mehta','Isha Patel','Vikram Rao','Neha Joshi'];
  rooms text[] := array['A-112','B-204','A-118','C-009','B-310','C-121','A-007','B-215'];
  phones text[] := array['9810000001','9810000002','9810000003','9810000004','9810000005','9810000006','9810000007','9810000008'];
  o uuid;
  i int;
  d int;
  st text;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = 'P0001'; end if;
  select id into v_shop from public.shops where owner = v_uid;
  if v_shop is not null then return v_shop; end if;

  perform set_config('app.seeding', 'on', true);

  insert into public.shops(owner, name, is_demo) values (v_uid, 'Hostel Laundry (Demo)', true) returning id into v_shop;

  for i in 1..8 loop
    insert into public.customers(shop_id, name, room, phone, created_at)
    values (v_shop, names[i], rooms[i], phones[i], now() - interval '30 days')
    returning id into o;
    c := array_append(c, o);
  end loop;

  -- 12 orders: (days ago, status)
  for i in 1..12 loop
    d := (array[0,0,0,1,1,2,2,3,4,5,6,8])[i];
    st := (array['received','received','received','received','ready','ready','received','ready','collected','ready','collected','collected'])[i];
    insert into public.orders(shop_id, customer_id, tag, status, expected_date, created_at, sent_at,
                              ready_at, collected_at, returned_count, mismatch, customer_ack, customer_ack_at)
    values (
      v_shop, c[((i - 1) % 8) + 1], i + 10, st,
      (now() - make_interval(days => d) + interval '1 day')::date,
      now() - make_interval(days => d, hours => 3 + i),
      now() - make_interval(days => d, hours => 3 + i) + interval '20 seconds',
      case when st in ('ready','collected') then now() - make_interval(days => d) + interval '20 hours' end,
      case when st = 'collected' then now() - make_interval(days => d) + interval '30 hours' end,
      case when st = 'collected' then (case when i = 12 then 4 else 5 end) end,
      (i = 12),
      case when i in (1,4,9,11) then 'ok' when i = 6 then 'issue' end,
      case when i in (1,4,6,9,11) then now() - make_interval(days => d, hours => 2) end
    ) returning id into o;

    insert into public.order_items(order_id, kind, qty, damaged) values
      (o, 'shirt', 2 + (i % 2), case when i in (3,6) then 1 else 0 end),
      (o, 'pant', 2, 0);
    if i % 3 = 0 then
      insert into public.order_items(order_id, kind, qty, damaged) values (o, 'bedsheet', 1, 0);
    end if;

    insert into public.order_photos(order_id, url, kind, created_at)
    values (o, '/demo/bundle-' || (((i - 1) % 4) + 1) || '.svg', 'bundle', now() - make_interval(days => d, hours => 3 + i));
    if i in (3,6) then
      insert into public.order_photos(order_id, url, kind, item_kind, created_at)
      values (o, '/demo/damage-1.svg', 'damage', 'shirt', now() - make_interval(days => d, hours => 3 + i));
    end if;
  end loop;

  -- Fix demo collected counts so only order 12 is a mismatch.
  update public.orders o2 set returned_count = (select sum(qty) from public.order_items where order_id = o2.id)
   where o2.shop_id = v_shop and o2.status = 'collected' and o2.mismatch = false;

  update public.orders set customer_ack_note = 'One shirt already had a small tear before I gave it'
   where shop_id = v_shop and customer_ack = 'issue';

  insert into public.order_notes(order_id, body, created_at)
  select id, 'Customer says one pant is missing. Checking the drying line.', collected_at + interval '1 hour'
    from public.orders where shop_id = v_shop and mismatch;

  perform set_config('app.seeding', 'off', true);
  return v_shop;
end $$;

-- Table access for signed-in users (row level security above still filters every row).
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;

-- Who may call what.
revoke all on function public.seed_demo_shop() from public, anon;
grant execute on function public.seed_demo_shop() to authenticated;
revoke all on function public.create_order(uuid,int,date,jsonb,jsonb) from public, anon;
grant execute on function public.create_order(uuid,int,date,jsonb,jsonb) to authenticated;
grant execute on function public.get_receipt(text) to anon, authenticated;
grant execute on function public.ack_receipt(text,text,text) to anon, authenticated;
revoke all on function public.my_shop_ids() from public, anon;
grant execute on function public.my_shop_ids() to authenticated;

-- ---------------------------------------------------------------
-- Photo storage
-- ---------------------------------------------------------------
-- Photos live in a public bucket under a random, unguessable path per shop,
-- so the receipt page can show them without a login.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

create policy photos_upload_own_folder on storage.objects for insert to authenticated
  with check (bucket_id = 'photos'
              and (storage.foldername(name))[1] in (select id::text from public.shops where owner = auth.uid()));
