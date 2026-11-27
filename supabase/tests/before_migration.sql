-- Data created with the first version of the schema, to check that the
-- update numbers existing orders correctly.
set role authenticated;
select set_config('request.jwt.claim.sub', '99999999-9999-9999-9999-999999999999', false);
insert into shops(name) values ('Old shop');
insert into customers(shop_id, name, phone) select id, 'Old customer', '9999999999' from shops;
select create_order((select id from customers limit 1), 1, null, '[{"kind":"shirt","qty":2}]', '[{"url":"x","kind":"bundle"}]');
select create_order((select id from customers limit 1), 2, null, '[{"kind":"shirt","qty":3}]', '[{"url":"x","kind":"bundle"}]');
select ack_receipt((select receipt_code from orders where tag = 2), 'issue', 'Gave 4 shirts');
reset role;
-- Make the first order clearly older.
select set_config('app.seeding', 'on', false);
update orders set created_at = now() - interval '2 days' where tag = 1;
select set_config('app.seeding', 'off', false);
select set_config('request.jwt.claim.sub', '', false);
