-- «Entregar QRs»: al darle los QR de una fecha a un RRPP se elige cuántos (por defecto, los de la fecha).
--
-- - rrpp_event_access.quota = cantidad entregada a esa persona, contando su propio pase. Null = la de
--   la fecha (events.rrpp_invite_quota) más `extra`, como hasta ahora: lo ya habilitado no cambia.
-- - Una cantidad entregada es fija: cambiar después la de la fecha no se la toca a nadie.
-- - event_rrpp_board sigue devolviendo `extra` como diferencia contra la de la fecha (puede ser
--   negativa), así la cuenta «fecha + extra» da siempre el total de cada uno.

alter table public.rrpp_event_access
  add column quota integer check (quota between 1 and 1000);
comment on column public.rrpp_event_access.quota is 'QR entregados a este RRPP para la fecha, contando su pase. Null = los de la fecha + extra.';

-- Pasarle `_extra` vuelve a la cuenta de antes (la de la fecha + extra): así lo usa la versión anterior del panel.
CREATE OR REPLACE FUNCTION public.set_rrpp_access(_event_id uuid, _rrpp_ids uuid[], _enabled boolean, _extra integer DEFAULT NULL::integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _count integer := 0;
  _id uuid;
begin
  if not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if not exists (select 1 from public.events where id = _event_id) then
    raise exception 'evento_inexistente';
  end if;
  if _extra is not null and (_extra < 0 or _extra > 50) then
    raise exception 'extra_invalido';
  end if;

  for _id in
    select r.user_id from public.user_roles r where r.user_id = any(_rrpp_ids) and r.role = 'rrpp'
  loop
    insert into public.rrpp_event_access (event_id, rrpp_id, enabled, extra, updated_by, updated_at)
    values (_event_id, _id, _enabled, coalesce(_extra, 0), auth.uid(), now())
    on conflict (event_id, rrpp_id) do update
      set enabled = excluded.enabled,
          extra = coalesce(_extra, public.rrpp_event_access.extra),
          quota = case when _extra is null then public.rrpp_event_access.quota end,
          updated_by = excluded.updated_by,
          updated_at = excluded.updated_at;

    if _enabled then
      insert into public.tickets (event_id, user_id, holder_name, holder_email, kind, rrpp_id, issued_by)
      select _event_id, p.id, nullif(p.full_name, ''), p.email, 'rrpp', p.id, auth.uid()
      from public.profiles p
      where p.id = _id
        and not exists (
          select 1 from public.tickets t
          where t.event_id = _event_id and t.user_id = _id and t.kind = 'rrpp' and t.status <> 'anulado'
        );
    else
      update public.tickets
      set status = 'anulado'
      where event_id = _event_id and user_id = _id and kind = 'rrpp' and status = 'valido';
    end if;
    _count := _count + 1;
  end loop;
  return _count;
end;
$function$;

-- `_change` = false (entregar): solo a quienes todavía no los tienen. Si otra persona ya le entregó a
-- alguien de la lista mientras tanto, no le pisa la cantidad. true (cambiar): a todos los indicados.
create function public.deliver_rrpp_qrs(_event_id uuid, _rrpp_ids uuid[], _quantity integer, _change boolean default false)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  _ids uuid[] := _rrpp_ids;
  _count integer;
begin
  if not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if _quantity is null or _quantity not between 1 and 1000 then
    raise exception 'cantidad_invalida';
  end if;
  -- De a una por fecha: dos entregas a la vez no se pisan.
  perform pg_advisory_xact_lock(hashtextextended('entregar:' || _event_id::text, 0));
  if not coalesce(_change, false) then
    _ids := array(
      select x from unnest(_rrpp_ids) x
      where not exists (
        select 1 from public.rrpp_event_access a where a.event_id = _event_id and a.rrpp_id = x and a.enabled
      )
    );
  end if;
  -- Habilita y crea el pase de cada uno.
  _count := public.set_rrpp_access(_event_id, _ids, true, 0);
  update public.rrpp_event_access
  set quota = _quantity
  where event_id = _event_id and rrpp_id = any(_ids) and enabled;
  return _count;
end;
$$;
comment on function public.deliver_rrpp_qrs is 'Habilita uno o varios RRPP para la fecha con _quantity QR cada uno, contando su pase. Devuelve a cuántos les entregó.';
revoke execute on function public.deliver_rrpp_qrs(uuid, uuid[], integer, boolean) from public, anon;
grant execute on function public.deliver_rrpp_qrs(uuid, uuid[], integer, boolean) to authenticated;

CREATE OR REPLACE FUNCTION public.issue_invitation(_event_id uuid, _holder_name text, _holder_email text DEFAULT NULL::text, _holder_phone text DEFAULT NULL::text, _ticket_type_id uuid DEFAULT NULL::uuid)
 RETURNS tickets
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _uid uuid := auth.uid();
  _is_orga boolean := private.has_role('organizador');
  _is_rrpp boolean := private.has_role('rrpp');
  _name text := nullif(trim(regexp_replace(coalesce(_holder_name, ''), '\s+', ' ', 'g')), '');
  _email text := nullif(lower(trim(coalesce(_holder_email, ''))), '');
  _phone text := nullif(trim(coalesce(_holder_phone, '')), '');
  _event public.events;
  _access public.rrpp_event_access;
  _used integer;
  _total integer;
  _user_id uuid;
  _ticket public.tickets;
begin
  if _uid is null or not (_is_orga or _is_rrpp) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if _name is null or char_length(_name) > 80 then
    raise exception 'nombre_invalido';
  end if;
  if _email is null then
    raise exception 'email_requerido';
  end if;
  if _email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'email_invalido';
  end if;
  if _phone is not null and _phone !~ '^[+\d][\d\s()-]{5,29}$' then
    raise exception 'telefono_invalido';
  end if;

  select * into _event from public.events where id = _event_id;
  if not found then
    raise exception 'evento_inexistente';
  end if;
  if _ticket_type_id is not null and not exists (
    select 1 from public.ticket_types where id = _ticket_type_id and event_id = _event_id and is_active
  ) then
    raise exception 'sector_invalido';
  end if;

  select id into _user_id from public.profiles where lower(email) = _email limit 1;

  perform pg_advisory_xact_lock(hashtextextended('emitir:' || _event_id::text, 0));

  if exists (
    select 1 from public.tickets t
    where t.event_id = _event_id and t.status <> 'anulado'
      and (lower(t.holder_email) = _email or (_user_id is not null and t.user_id = _user_id))
  ) then
    raise exception 'ya_tiene_qr';
  end if;

  if not _is_orga then
    if _event.status <> 'publicado' or _event.starts_at < now() - interval '12 hours' then
      raise exception 'evento_no_disponible';
    end if;
    select * into _access from public.rrpp_event_access where event_id = _event_id and rrpp_id = _uid;
    if not found or not _access.enabled then
      raise exception 'rrpp_no_habilitado';
    end if;
    select count(*) into _used
    from public.tickets where event_id = _event_id and rrpp_id = _uid and status <> 'anulado';
    if _used >= coalesce(_access.quota, _event.rrpp_invite_quota + _access.extra) then
      raise exception 'cupo_agotado';
    end if;
    if _event.rrpp_total_cap is not null then
      select count(*) into _total
      from public.tickets
      where event_id = _event_id and (rrpp_id is not null or kind = 'premio') and status <> 'anulado';
      if _total >= _event.rrpp_total_cap then
        raise exception 'tope_alcanzado';
      end if;
    end if;
  end if;

  insert into public.tickets (event_id, user_id, holder_name, holder_email, holder_phone, kind, ticket_type_id, issued_by, rrpp_id)
  values (_event_id, _user_id, _name, _email, _phone, 'invitacion', _ticket_type_id, _uid, case when _is_orga then null else _uid end)
  returning * into _ticket;

  return _ticket;
end;
$function$

;

CREATE OR REPLACE FUNCTION public.rrpp_event_status()
 RETURNS TABLE(event_id uuid, enabled boolean, quota integer, used integer, cap integer, cap_used integer, pass_code text, manager_name text)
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
           (select m.full_name from public.profiles me join public.profiles m on m.id = me.manager_id where me.id = _uid)
    from public.events e
    left join public.rrpp_event_access a on a.event_id = e.id and a.rrpp_id = _uid
    where e.status = 'publicado' and e.starts_at >= now() - interval '12 hours'
    order by e.starts_at;
end;
$function$

;

CREATE OR REPLACE FUNCTION public.event_rrpp_board(_event_id uuid)
 RETURNS TABLE(rrpp_id uuid, full_name text, email text, phone text, manager_id uuid, manager_name text, enabled boolean, extra integer, issued integer, used integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return query
    select p.id, p.full_name, p.email, p.phone, p.manager_id, m.full_name,
           coalesce(a.enabled, false), coalesce(a.quota - e.rrpp_invite_quota, a.extra, 0),
           coalesce(c.issued, 0)::integer, coalesce(c.used, 0)::integer
    from public.profiles p
    join public.user_roles r on r.user_id = p.id and r.role = 'rrpp'
    left join public.profiles m on m.id = p.manager_id
    join public.events e on e.id = _event_id
    left join public.rrpp_event_access a on a.event_id = _event_id and a.rrpp_id = p.id
    left join (
      select t.rrpp_id,
             count(*) filter (where t.status <> 'anulado') as issued,
             count(*) filter (where t.status = 'usado') as used
      from public.tickets t
      where t.event_id = _event_id and t.rrpp_id is not null
      group by t.rrpp_id
    ) c on c.rrpp_id = p.id
    order by lower(p.full_name);
end;
$function$

;
