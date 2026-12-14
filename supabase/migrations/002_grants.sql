revoke execute on function public.handle_new_user() from anon, authenticated, public;
revoke execute on function public.my_company_id() from anon, public;
revoke execute on function public.my_role() from anon, public;
grant execute on function public.my_company_id() to authenticated;
grant execute on function public.my_role() to authenticated;
