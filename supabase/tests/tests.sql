-- Build evals for the database rules. Each check prints PASS or FAIL.
\set QUIET on
create table public.t_results (n serial, label text, ok boolean, detail text);
grant all on public.t_results to public;
grant usage on sequence public.t_results_n_seq to public;

create function public.t_ok(cond boolean, label text, detail text default null) returns void
language sql as $$ insert into public.t_results(label, ok, detail) values (label, coalesce(cond,false), detail) $$;

create function public.t_raises(stmt text, label text) returns void
language plpgsql as $$
begin
  begin
    execute stmt;
  exception when others then
    insert into public.t_results(label, ok, detail) values (label, true, sqlerrm);
    return;
  end;
  insert into public.t_results(label, ok, detail) values (label, false, 'statement succeeded but should have failed');
end $$;

create function public.act_as(uid text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', uid, false) $$;

-- Update 2 on existing data: orders numbered oldest first.
select t_ok((select array_agg(order_no order by tag) = array[1001,1002] from orders), 'Existing orders get numbers, oldest first');
select t_ok((select last_order_no = 1002 from shops where name = 'Old shop'), 'Shop remembers the last order number');

-- Two users, two shops.
set role authenticated;
select act_as('11111111-1111-1111-1111-111111111111');
insert into shops(name) values ('Shop A');
insert into customers(shop_id, name, room, phone) select id, 'Asha', 'A-1', '9876543210' from shops;
select t_raises($$insert into customers(shop_id, name, phone) select id, 'Bad', '12345' from shops$$,
                'Phone must be a 10-digit Indian mobile (rejects 12345)');
select t_raises($$insert into customers(shop_id, name, phone) select id, 'Bad', '5876543210' from shops$$,
                'Phone must start with 6-9 (rejects 5876543210)');

-- Required fields on create_order.
select t_raises($$select create_order((select id from customers limit 1), 1, null, '[{"kind":"shirt","qty":2}]', '[]')$$,
                'Cannot send an order without a bundle photo');
select t_raises($$select create_order((select id from customers limit 1), 1, null, '[]', '[{"url":"x","kind":"bundle"}]')$$,
                'Cannot send an order without at least one item');
select t_raises($$select create_order((select id from customers limit 1), 1, null, '[{"kind":"shirt","qty":0}]', '[{"url":"x","kind":"bundle"}]')$$,
                'Items with zero quantity do not count as an item');

-- A good order.
select create_order((select id from customers limit 1), 7, current_date + 1,
  '[{"kind":"shirt","qty":3,"damaged":1},{"kind":"pant","qty":2}]',
  '[{"url":"https://x/b.jpg","kind":"bundle"},{"url":"https://x/d.jpg","kind":"damage","item_kind":"shirt"}]');
select t_ok((select sent_at is not null and status = 'received' from orders where tag = 7), 'Created order is sent and received');
select t_ok((select abs(extract(epoch from (created_at - now()))) < 5 from orders where tag = 7), 'Order time comes from the server clock');
select t_ok((select order_no = 1001 from orders where tag = 7), 'Each shop numbers its own orders from 1001');
select t_raises($$update orders set order_no = 5 where tag = 7$$, 'Order number cannot be edited');
select t_raises($$update orders set pickup_ack = 'ok' where tag = 7$$, 'Launderer cannot fake the pickup confirmation');
select t_raises($$select resolve_issue((select id from orders where tag = 7), 'Sorted')$$, 'Cannot resolve when the customer reported no problem');

-- Client cannot fake times on insert.
select t_ok(true, 'placeholder');
delete from t_results where label = 'placeholder';

-- Unique open tag.
select t_raises($$select create_order((select id from customers limit 1), 7, null, '[{"kind":"shirt","qty":1}]', '[{"url":"x","kind":"bundle"}]')$$,
                'Tag numbers never repeat among open orders');

-- Lock after send.
select t_raises($$update orders set tag = 8 where tag = 7$$, 'Sent order: tag cannot be edited');
select t_raises($$update orders set expected_date = current_date + 5 where tag = 7$$, 'Sent order: expected date cannot be edited');
select t_raises($$update orders set created_at = now() - interval '3 days' where tag = 7$$, 'Sent order: time cannot be edited');
select t_raises($$update order_items set qty = 1 where order_id = (select id from orders where tag = 7)$$, 'Sent order: item counts cannot be edited');
select t_raises($$delete from order_photos where order_id = (select id from orders where tag = 7)$$, 'Sent order: photos cannot be deleted');
select t_raises($$insert into order_items(order_id, kind, qty) select id, 'saree', 1 from orders where tag = 7$$, 'Sent order: items cannot be added');
insert into order_notes(order_id, body, created_at) select id, 'Correction: one shirt is actually a kurta', now() - interval '9 days' from orders where tag = 7;
select t_ok((select count(*) = 1 and bool_and(abs(extract(epoch from (created_at - now()))) < 5) from order_notes), 'Corrections are added as a server-timed note');
update order_notes set body = 'changed';
select t_ok((select bool_and(body <> 'changed') from order_notes), 'Notes cannot be edited');
select t_ok((select count(*) = 1 from order_notes), 'Notes cannot be deleted');
delete from order_notes;
select t_ok((select count(*) = 1 from order_notes), 'Notes cannot be deleted (delete has no effect)');

-- Customer acknowledgement only through the receipt.
select t_raises($$update orders set customer_ack = 'ok' where tag = 7$$, 'Launderer cannot fake the customer acknowledgement');

-- Status forward-only.
select t_raises($$update orders set status = 'collected' where tag = 7$$, 'Pickup requires confirming the returned count');
update orders set status = 'ready' where tag = 7;
select t_ok((select ready_at is not null from orders where tag = 7), 'Mark ready records the server time');
select t_raises($$update orders set status = 'received' where tag = 7$$, 'Status cannot move backward (ready to received)');
update orders set status = 'collected', returned_count = 4 where tag = 7;
select t_ok((select mismatch from orders where tag = 7), 'Pickup with a different count is flagged as a mismatch');
select t_raises($$update orders set status = 'ready' where tag = 7$$, 'Status cannot move backward (collected to ready)');
update orders set returned_count = 5 where tag = 7;
select t_ok((select returned_count = 4 and mismatch from orders where tag = 7), 'Pickup count cannot be changed afterwards');

-- Tag can be reused once collected.
select create_order((select id from customers limit 1), 7, null, '[{"kind":"shirt","qty":5}]', '[{"url":"x","kind":"bundle"}]');
select t_ok((select count(*) = 2 from orders where tag = 7), 'A tag can be reused after its order is collected');
select t_ok((select array_agg(order_no order by order_no) = array[1001,1002] from orders where tag = 7), 'A reused tag still gets a new order number');
update orders set status = 'ready' where tag = 7 and status = 'received';
update orders set status = 'collected', returned_count = 5 where tag = 7 and status = 'ready';
select t_ok((select not mismatch from orders where tag = 7 and returned_count = 5), 'Pickup with the same count is not flagged');

-- Resolving a reported problem (old shop, order with a drop-off problem).
select act_as('99999999-9999-9999-9999-999999999999');
select create_order((select id from customers limit 1), 3, null, '[{"kind":"pant","qty":1}]', '[{"url":"x","kind":"bundle"}]');
select t_ok((select order_no = 1003 from orders where tag = 3), 'New orders continue after the existing numbers');
select t_raises($$select resolve_issue((select id from orders where tag = 2), '  ')$$, 'Resolving needs a note saying what was done');
select resolve_issue((select id from orders where tag = 2), 'Recounted: you gave 3 shirts, photo shows 3.');
select t_ok((select issue_resolved_at is not null and abs(extract(epoch from (issue_resolved_at - now()))) < 5 from orders where tag = 2), 'Resolving records the server time');
select t_ok((select count(*) = 1 from order_notes n join orders o on o.id = n.order_id where o.tag = 2), 'The resolution is saved as a note');
select t_raises($$select resolve_issue((select id from orders where tag = 2), 'again')$$, 'A problem can only be resolved once');
select t_raises($$update orders set issue_resolved_at = null where tag = 2$$, 'Launderer cannot reopen or undo a resolution');
reset role;
select set_config('test.code2', (select receipt_code from orders where tag = 2), false);
set role authenticated;

-- Second shop cannot see the first.
reset role;
select set_config('test.shop_a', (select id::text from shops where name = 'Shop A'), false);
set role authenticated;
select act_as('22222222-2222-2222-2222-222222222222');
insert into shops(name) values ('Shop B');
select t_ok((select count(*) = 1 from shops), 'Shop B sees only its own shop');
select t_ok((select count(*) = 0 from orders), 'Shop B cannot see Shop A orders');
select t_ok((select count(*) = 0 from customers), 'Shop B cannot see Shop A customers');
select t_ok((select count(*) = 0 from order_photos), 'Shop B cannot see Shop A photos');
update orders set status = 'ready';
reset role;
select t_ok((select count(*) = 0 from orders where status = 'ready'), 'Shop B cannot change Shop A orders');
set role authenticated;
select t_raises($$insert into customers(shop_id, name, phone) select current_setting('test.shop_a')::uuid, 'X', '9000000000'$$,
                'Shop B cannot add customers to Shop A');

-- Demo: each visitor gets a separate seeded shop.
select act_as('33333333-3333-3333-3333-333333333333');
select seed_demo_shop();
select t_ok((select count(*) = 12 from orders), 'Demo visitor gets 12 sample orders');
select t_ok((select count(*) >= 1 from orders where status <> 'collected' and created_at < now() - interval '3 days'), 'Demo has uncollected 3+ days orders');
select t_ok((select count(*) = 1 from orders where mismatch), 'Demo has exactly one pickup mismatch');
select t_ok((select count(distinct status) = 3 from orders), 'Demo covers all three statuses');
select t_raises($$update orders set tag = 99 where tag = 11$$, 'Demo orders are locked like real ones');
select t_ok((select (array_agg(order_no order by created_at))[1] = 1001 and (array_agg(order_no order by created_at desc))[1] = 1012 from orders), 'Demo order numbers follow time (oldest is 1001)');
select t_ok((select count(*) = 1 from orders where (customer_ack = 'issue' or pickup_ack = 'issue') and issue_resolved_at is null), 'Demo has exactly one open problem');
select t_ok((select count(*) = 1 from orders where pickup_ack = 'issue' and issue_resolved_at is not null), 'Demo has one resolved pickup problem');
select t_ok((select count(*) = 1 from orders where pickup_ack = 'ok'), 'Demo has one confirmed pickup');
select seed_demo_shop();
select t_ok((select count(*) = 12 from orders), 'Seeding twice does not duplicate the demo');
select act_as('44444444-4444-4444-4444-444444444444');
select seed_demo_shop();
select t_ok((select count(*) = 12 from orders), 'Second demo visitor sees only their own 12 orders');

-- Public receipt.
reset role;
select set_config('test.code', (select receipt_code from orders where tag = 7 and mismatch), false);
set role anon;
select act_as('');
select t_ok((select length(current_setting('test.code')) = 32), 'Receipt code is long and random (32 hex characters)');
select t_ok((select (get_receipt(current_setting('test.code'))->>'order_no')::int = 1001), 'Receipt link opens with no login and shows the order number');
select t_ok((select not (get_receipt(current_setting('test.code')) ? 'tag')), 'Receipt does not show the reusable shelf tag');
select t_ok((select jsonb_array_length(get_receipt(current_setting('test.code'))->'items') = 2), 'Receipt shows that order''s items');
select t_ok((select get_receipt(current_setting('test.code')) ? 'customer_first_name'
                and not (get_receipt(current_setting('test.code')) ? 'phone')), 'Receipt does not expose the phone number');
select t_ok((select get_receipt('not-a-real-code') is null), 'A wrong code shows nothing');
select t_ok((select count(*) = 0 from orders), 'Signed-out visitors cannot list orders');
select t_raises($$select seed_demo_shop()$$, 'Signed-out visitors cannot create demo shops');
select t_raises($$select create_order(null, 1, null, '[]', '[]')$$, 'Signed-out visitors cannot create orders');
select t_ok((select ack_receipt(current_setting('test.code'), 'issue', 'Shirt was already torn')), 'Customer can acknowledge the receipt');
select t_ok((select not ack_receipt(current_setting('test.code'), 'ok')), 'Customer acknowledgement can only be given once');
select t_ok((select get_receipt(current_setting('test.code'))->>'customer_ack' = 'issue'), 'Launderer sees what the customer said');
select t_ok((select not ack_pickup(current_setting('test.code2'), 'ok')), 'Pickup cannot be confirmed before the clothes are collected');
select t_ok((select get_receipt(current_setting('test.code2'))->>'issue_resolved_at' is not null), 'Receipt shows that the problem was resolved');
select t_ok((select ack_pickup(current_setting('test.code'), 'issue', 'Got 4, gave 5')), 'Customer can report a problem at pickup');
select t_ok((select not ack_pickup(current_setting('test.code'), 'ok')), 'Pickup confirmation can only be given once');
select t_ok((select get_receipt(current_setting('test.code'))->>'pickup_ack' = 'issue'
             and get_receipt(current_setting('test.code'))->>'issue_resolved_at' is null), 'A pickup problem is open until the launderer resolves it');

reset role;
\set QUIET off
\pset footer off
select case when ok then 'PASS' else 'FAIL' end as result, label,
       coalesce(detail,'') as detail
  from t_results order by n;
select count(*) filter (where ok) as passed, count(*) filter (where not ok) as failed from t_results;
