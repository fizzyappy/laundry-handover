-- Update 2: order numbers for customers, pickup confirmation, resolving issues.
-- Paste this whole file into Supabase > SQL Editor > New query, then Run.
-- Run it once, after schema.sql. Existing orders keep their data and get numbers.

begin;

-- ---------------------------------------------------------------
-- New columns
-- ---------------------------------------------------------------

-- Customers see a permanent order number (tags get reused, so they are
-- only for finding the bundle on the shelf).
alter table public.shops  add column last_order_no int not null default 1000;
alter table public.orders add column order_no int;

-- Customer confirms (or disputes) the count when they collect.
alter table public.orders add column pickup_ack text check (pickup_ack in ('ok','issue'));
alter table public.orders add column pickup_ack_note text check (pickup_ack_note is null or char_length(pickup_ack_note) <= 500);
alter table public.orders add column pickup_ack_at timestamptz;

-- Launderer closes a reported problem (with a note saying what was done).
alter table public.orders add column issue_resolved_at timestamptz;

-- Number the orders that already exist, oldest first, per shop.
select set_config('app.seeding', 'on', true);
with n as (
  select id, 1000 + row_number() over (partition by shop_id order by created_at, id) as no
    from public.orders
)
update public.orders o set order_no = n.no from n where o.id = n.id;
update public.shops s set last_order_no = coalesce((select max(order_no) from public.orders where shop_id = s.id), 1000);
select set_config('app.seeding', 'off', true);

alter table public.orders alter column order_no set not null;
create unique index orders_no_per_shop on public.orders(shop_id, order_no);

-- ---------------------------------------------------------------
-- Rules
-- ---------------------------------------------------------------

create or replace function public.orders_before_insert() returns trigger
language plpgsql as $$
begin
  -- Next order number for this shop (the row lock keeps numbers unique).
  update public.shops set last_order_no = last_order_no + 1
   where id = new.shop_id
   returning last_order_no into new.order_no;

  if not public.is_seeding() then
    new.created_at := now();
    new.sent_at := null;      -- an order is sent only via create_order
    new.ready_at := null;
    new.collected_at := null;
    new.status := 'received';
    new.customer_ack := null;
    new.customer_ack_note := null;
    new.customer_ack_at := null;
    new.pickup_ack := null;
    new.pickup_ack_note := null;
    new.pickup_ack_at := null;
    new.issue_resolved_at := null;
    new.mismatch := false;
    new.returned_count := null;
  end if;
  return new;
end $$;

create or replace function public.orders_before_update() returns trigger
language plpgsql as $$
declare
  rank_old int := array_position(array['received','ready','collected'], old.status);
  rank_new int := array_position(array['received','ready','collected'], new.status);
  by_customer boolean := coalesce(current_setting('app.ack', true), '') = 'on';
begin
  if public.is_seeding() then
    return new;
  end if;

  -- Fields that never change after creation.
  if new.id <> old.id or new.shop_id <> old.shop_id or new.created_at <> old.created_at
     or new.receipt_code <> old.receipt_code or new.order_no <> old.order_no then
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

  -- What the customer said is written only by ack_receipt() / ack_pickup().
  if not by_customer and (
       new.customer_ack is distinct from old.customer_ack
    or new.customer_ack_note is distinct from old.customer_ack_note
    or new.customer_ack_at is distinct from old.customer_ack_at
    or new.pickup_ack is distinct from old.pickup_ack
    or new.pickup_ack_note is distinct from old.pickup_ack_note
    or new.pickup_ack_at is distinct from old.pickup_ack_at) then
    raise exception 'only the customer can confirm or report a problem' using errcode = 'P0001';
  end if;

  -- Resolving: only an open problem, only once, at server time.
  if not by_customer and new.issue_resolved_at is distinct from old.issue_resolved_at then
    if old.issue_resolved_at is not null or new.issue_resolved_at is null then
      raise exception 'this problem is already resolved' using errcode = 'P0001';
    end if;
    if not (coalesce(old.customer_ack, '') = 'issue' or coalesce(old.pickup_ack, '') = 'issue') then
      raise exception 'the customer has not reported a problem' using errcode = 'P0001';
    end if;
    new.issue_resolved_at := now();
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------
-- Functions the app calls
-- ---------------------------------------------------------------

-- Launderer answers a reported problem: the note is the answer, then it is resolved.
create or replace function public.resolve_issue(p_order uuid, p_note text) returns public.orders
language plpgsql security invoker set search_path = public as $$
declare
  v_order public.orders;
begin
  if char_length(trim(coalesce(p_note, ''))) = 0 then
    raise exception 'write what you did about it' using errcode = 'P0001';
  end if;
  insert into public.order_notes(order_id, body) values (p_order, left(trim(p_note), 500));
  update public.orders set issue_resolved_at = now() where id = p_order returning * into v_order;
  if v_order.id is null then raise exception 'order not found' using errcode = 'P0001'; end if;
  return v_order;
end $$;

-- Customer confirms the count at pickup: once only, after collection.
-- Reporting a problem reopens the order as an open issue.
create or replace function public.ack_pickup(p_code text, p_ack text, p_note text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_done boolean;
begin
  if p_ack not in ('ok','issue') then raise exception 'bad ack' using errcode = 'P0001'; end if;
  perform set_config('app.ack', 'on', true);
  update public.orders
     set pickup_ack = p_ack,
         pickup_ack_note = nullif(left(trim(coalesce(p_note,'')), 500), ''),
         pickup_ack_at = now(),
         issue_resolved_at = case when p_ack = 'issue' then null else issue_resolved_at end
   where receipt_code = p_code and status = 'collected' and pickup_ack is null;
  v_done := found;
  perform set_config('app.ack', 'off', true);
  return v_done;
end $$;

-- Public receipt: shows the order number, not the shelf tag.
create or replace function public.get_receipt(p_code text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'shop', s.name,
    'is_demo', s.is_demo,
    'order_no', o.order_no,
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
    'pickup_ack', o.pickup_ack,
    'pickup_ack_note', o.pickup_ack_note,
    'pickup_ack_at', o.pickup_ack_at,
    'issue_resolved_at', o.issue_resolved_at,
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

-- Demo shop: oldest order gets the lowest number; shows one open problem,
-- one resolved pickup problem and one confirmed pickup.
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

  -- 12 orders: (days ago, status). Inserted oldest first so numbers follow time.
  for i in reverse 12..1 loop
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

  -- Open problem at drop-off (tag 16).
  update public.orders set customer_ack_note = 'One shirt already had a small tear before I gave it'
   where shop_id = v_shop and customer_ack = 'issue';

  -- Confirmed pickup (tag 21).
  update public.orders set pickup_ack = 'ok', pickup_ack_at = collected_at + interval '2 hours'
   where shop_id = v_shop and tag = 21;

  -- Pickup problem that the launderer resolved (tag 22).
  update public.orders
     set pickup_ack = 'issue', pickup_ack_note = 'Got 4 items, I gave 5. One pant is missing.',
         pickup_ack_at = collected_at + interval '1 hour',
         issue_resolved_at = collected_at + interval '5 hours'
   where shop_id = v_shop and mismatch;
  insert into public.order_notes(order_id, body, created_at)
  select id, 'Found the pant on the drying line. Kept it aside for you, collect any time.', collected_at + interval '5 hours'
    from public.orders where shop_id = v_shop and mismatch;

  perform set_config('app.seeding', 'off', true);
  return v_shop;
end $$;

-- Who may call what.
grant execute on function public.get_receipt(text) to anon, authenticated;
grant execute on function public.ack_pickup(text,text,text) to anon, authenticated;
revoke all on function public.resolve_issue(uuid,text) from public, anon;
grant execute on function public.resolve_issue(uuid,text) to authenticated;

commit;
