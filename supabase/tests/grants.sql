-- Supabase grants table access to these roles by default; RLS does the filtering.
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select on all tables in schema public to anon;
grant select, insert on storage.objects to authenticated;
