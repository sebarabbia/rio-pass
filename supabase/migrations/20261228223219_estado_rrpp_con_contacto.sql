-- Estado del RRPP en cada fecha: suma cuántos le quedan para invitar (sin contar el suyo)
-- y el celular de su organizador, para escribirle por WhatsApp.
drop function public.rrpp_event_status();
CREATE OR REPLACE FUNCTION public.rrpp_event_status()
 RETURNS TABLE(event_id uuid, enabled boolean, quota integer, used integer, cap integer, cap_used integer, pass_code text, manager_name text, in_hand integer, spare integer, manager_phone text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _uid uuid := auth.uid();
begin
  if not private.has_role('rrpp') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return query
    select e.id,
           coalesce(a.enabled, false),
           case when coalesce(a.enabled, false) then coalesce(a.quota, e.rrpp_invite_quota + a.extra) else 0 end,
           (select count(*) from public.tickets t where t.event_id = e.id and t.rrpp_id = _uid and t.status <> 'anulado')::integer,
           e.rrpp_total_cap,
           (select count(*) from public.tickets t where t.event_id = e.id and (t.rrpp_id is not null or t.kind = 'premio') and t.status <> 'anulado')::integer,
           (select t.code from public.tickets t
             where t.event_id = e.id and t.user_id = _uid and t.kind = 'rrpp' and t.status <> 'anulado' limit 1),
           m.full_name,
           (select count(*) from public.tickets t
             where t.event_id = e.id and t.rrpp_id = _uid and t.user_id = _uid and t.status = 'valido')::integer,
           (select count(*) from public.tickets t
             where t.event_id = e.id and t.rrpp_id = _uid and t.user_id = _uid and t.kind = 'invitacion' and t.status = 'valido')::integer,
           m.phone
    from public.events e
    left join public.rrpp_event_access a on a.event_id = e.id and a.rrpp_id = _uid
    left join public.profiles me on me.id = _uid
    left join public.profiles m on m.id = me.manager_id
    where e.status = 'publicado' and e.is_test = private.is_test_user() and e.starts_at >= now() - interval '12 hours'
    order by e.starts_at;
end;
$function$;
revoke execute on function public.rrpp_event_status() from public, anon;
grant execute on function public.rrpp_event_status() to authenticated;
