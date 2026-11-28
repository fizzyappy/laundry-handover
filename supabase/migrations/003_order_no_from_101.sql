-- Update 3: order numbers start at #101 for each shop (instead of #1001).
-- Paste this whole file into Supabase > SQL Editor > New query, then Run.
-- Safe to run once after 002. Existing orders keep their order, just smaller numbers.

begin;

alter table public.shops alter column last_order_no set default 100;

-- Renumber every shop's orders 101, 102, 103 ... oldest first.
select set_config('app.seeding', 'on', true);
with n as (
  select id, 100 + row_number() over (partition by shop_id order by order_no, created_at, id) as no
    from public.orders
)
update public.orders o set order_no = -n.no from n where o.id = n.id;   -- step 1: negative, avoids clashes
update public.orders set order_no = -order_no where order_no < 0;       -- step 2: final numbers
update public.shops s set last_order_no = coalesce((select max(order_no) from public.orders where shop_id = s.id), 100);
select set_config('app.seeding', 'off', true);

commit;
