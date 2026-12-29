-- 1. Un QR transferido es del invitado: el RRPP ya no lo ve ni lo anula (lo anula un organizador).
--    Para su lista de invitados usa rrpp_guests, que no trae el código.
-- 2. Reservas sin pagar: hasta 6 por día por cuenta y fecha.
-- 3. Las cuentas de la fecha de prueba solo nacen desde el panel (create_test_event).

drop policy "tickets: propios, emitidos por mí (RRPP) u organizador" on public.tickets;
create policy "tickets: propios u organizador" on public.tickets
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.has_role('organizador'::public.app_role)));

create function public.rrpp_guests(_event_id uuid)
 returns table(id uuid, holder_name text, holder_email text, status public.ticket_status, used_at timestamptz)
 language sql
 stable security definer
 set search_path to ''
as $function$
  select t.id, t.holder_name, t.holder_email, t.status, t.used_at
  from public.tickets t
  where t.event_id = _event_id
    and t.rrpp_id = (select auth.uid())
    and t.kind = 'invitacion'
    and t.user_id is distinct from t.rrpp_id
  order by t.created_at, t.id
$function$;
revoke execute on function public.rrpp_guests(uuid) from public, anon;
grant execute on function public.rrpp_guests(uuid) to authenticated;

-- Las dos funciones que siguen cambian en un solo lugar: se parte de la definición vigente.
do $do$
declare
  _def text;
  _old text;
  _new text;
begin
  _def := pg_get_functiondef('public.void_ticket(uuid)'::regprocedure);
  _old := E'\n    or (private.has_role(''rrpp'') and _ticket.issued_by = auth.uid() and _ticket.kind = ''invitacion'')';
  if position(_old in _def) = 0 then
    raise exception 'void_ticket no es la esperada';
  end if;
  execute replace(_def, _old, '');

  _def := pg_get_functiondef('public.create_ticket_order(uuid, uuid, jsonb, uuid)'::regprocedure);
  _old := E'    raise exception ''demasiados_intentos'';\n  end if;\n';
  _new := _old
    || E'  if not _event.is_test and (\n'
    || E'    select count(*) from public.orders\n'
    || E'    where user_id = _buyer and event_id = _event_id and kind = ''entradas''\n'
    || E'      and status in (''pendiente'', ''cancelado'') and created_at > now() - interval ''24 hours''\n'
    || E'  ) >= 6 then\n'
    || E'    raise exception ''demasiados_intentos'';\n'
    || E'  end if;\n';
  if position(_old in _def) = 0 or position('24 hours' in _def) > 0 then
    raise exception 'create_ticket_order no es la esperada';
  end if;
  execute replace(_def, _old, _new);
end;
$do$;

create or replace function private.handle_new_user()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  insert into public.profiles (id, full_name, phone, email, is_test)
  values (
    new.id,
    left(coalesce(trim(new.raw_user_meta_data ->> 'full_name'), ''), 80),
    nullif(left(coalesce(trim(new.raw_user_meta_data ->> 'phone'), new.phone, ''), 30), ''),
    new.email,
    -- Solo las que crea la base (private.test_account), no las que se registran por la web.
    coalesce(lower(new.email) like '%@prueba.invalid', false) and session_user <> 'supabase_auth_admin'
  );
  insert into public.user_roles (user_id, role) values (new.id, 'cliente');

  if new.email is not null then
    update public.tickets
    set user_id = new.id
    where user_id is null and lower(holder_email) = lower(new.email);

    insert into public.attendances (event_id, user_id, method, first_scan_id, created_at)
    select t.event_id, new.id, 'qr',
           (select a.id from public.access_scans a where a.ticket_id = t.id and a.result = 'permitido' order by a.id limit 1),
           coalesce(t.used_at, now())
    from public.tickets t
    where t.user_id = new.id and t.status = 'usado'
    on conflict do nothing;
  end if;
  return new;
end;
$function$;
