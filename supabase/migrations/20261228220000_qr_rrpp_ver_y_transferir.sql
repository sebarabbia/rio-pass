-- Los QR del RRPP funcionan como en Passline: al entregárselos se crean todos (el suyo cuenta como uno
-- más), los ve en su cuenta y cada uno lo muestra o lo transfiere. Y a una misma persona se le puede
-- mandar más de un QR para la misma fecha.
--
-- - Los que tiene para transferir son tickets 'invitacion' con user_id = rrpp_id. Al transferirlos cambia
--   el dueño y el código; rrpp_id queda, así cuentan para su cupo y le suman los puntos cuando entran.
-- - En la puerta, uno de esos es «Invitado de ...» y sale en verde: el azul es solo para el RRPP.

create function private.is_spare_qr(_t public.tickets)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select _t.kind = 'invitacion' and _t.rrpp_id is not null and _t.user_id is not distinct from _t.rrpp_id
$$;
comment on function private.is_spare_qr is 'Un QR que se le entregó a un RRPP y todavía no transfirió.';

-- La entrada normal: la primera que no sea VIP ni +25.
create function private.default_ticket_type(_event_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select tt.id from public.ticket_types tt
  where tt.event_id = _event_id and tt.is_active
  order by tt.name ~* 'vip|\+ ?25', tt.sort_order, tt.name
  limit 1
$$;

create function private.add_rrpp_qrs(_event_id uuid, _rrpp_id uuid, _n integer)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.tickets (event_id, user_id, holder_name, holder_email, kind, ticket_type_id, rrpp_id, issued_by)
  select _event_id, p.id, left(coalesce('Invitado de ' || nullif(trim(p.full_name), ''), 'Invitado'), 80), p.email, 'invitacion',
         private.default_ticket_type(_event_id),
         p.id, p.id
  from public.profiles p, generate_series(1, _n)
  where p.id = _rrpp_id
$$;

-- Deja al RRPP con la cantidad que tiene entregada: crea los que faltan o anula de los que no transfirió.
-- Lo que ya transfirió o usó no se toca.
create function private.fill_rrpp_qrs(_event_id uuid, _rrpp_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _diff integer;
begin
  select coalesce(a.quota, e.rrpp_invite_quota + a.extra) - (
    select count(*) from public.tickets t where t.event_id = _event_id and t.rrpp_id = _rrpp_id and t.status <> 'anulado'
  ) into _diff
  from public.rrpp_event_access a
  join public.events e on e.id = a.event_id
  where a.event_id = _event_id and a.rrpp_id = _rrpp_id and a.enabled;

  if _diff > 0 then
    perform private.add_rrpp_qrs(_event_id, _rrpp_id, _diff);
  elsif _diff < 0 then
    -- Las condiciones se repiten afuera: si justo lo está transfiriendo, no se lo anula al otro.
    update public.tickets t set status = 'anulado'
    where t.id in (
      select x.id from public.tickets x
      where x.event_id = _event_id and x.rrpp_id = _rrpp_id and x.status = 'valido' and private.is_spare_qr(x)
      order by x.created_at desc, x.id limit -_diff
    ) and t.status = 'valido' and t.user_id = t.rrpp_id;
  end if;
end;
$$;

revoke execute on function private.is_spare_qr(public.tickets), private.default_ticket_type(uuid), private.add_rrpp_qrs(uuid, uuid, integer), private.fill_rrpp_qrs(uuid, uuid) from public, anon, authenticated;

-- Habilitar crea su QR y los de transferir; quitar anula los que no usó ni transfirió.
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

  -- Mismo candado que emitir y canjear: el tope de la fecha se cuenta de a uno.
  perform pg_advisory_xact_lock(hashtextextended('emitir:' || _event_id::text, 0));

  for _id in
    select r.user_id from public.user_roles r where r.user_id = any(_rrpp_ids) and r.role = 'rrpp'
      and (select p.is_test from public.profiles p where p.id = r.user_id) = (select e.is_test from public.events e where e.id = _event_id)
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
      perform private.fill_rrpp_qrs(_event_id, _id);
    else
      update public.tickets
      set status = 'anulado'
      where event_id = _event_id and user_id = _id and rrpp_id = _id and kind in ('rrpp', 'invitacion') and status = 'valido';
    end if;
    _count := _count + 1;
  end loop;
  return _count;
end;
$function$;

-- Entregar más de lo que queda del tope de la fecha no se hace a medias: avisa y no entrega nada.
CREATE OR REPLACE FUNCTION public.deliver_rrpp_qrs(_event_id uuid, _rrpp_ids uuid[], _quantity integer, _change boolean DEFAULT false)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _ids uuid[] := _rrpp_ids;
  _count integer;
  _before integer;
  _after integer;
  _cap integer;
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
  perform pg_advisory_xact_lock(hashtextextended('emitir:' || _event_id::text, 0));
  select rrpp_total_cap into _cap from public.events where id = _event_id;
  _before := _cap - private.free_qr_left(_event_id);

  -- Primero la cantidad: al habilitarlos se crean esos QR.
  insert into public.rrpp_event_access (event_id, rrpp_id, enabled, extra, quota, updated_by)
  select _event_id, r.user_id, false, 0, _quantity, auth.uid()
  from public.user_roles r
  join public.profiles p on p.id = r.user_id
  join public.events e on e.id = _event_id
  where r.user_id = any(_ids) and r.role = 'rrpp' and p.is_test = e.is_test
  on conflict (event_id, rrpp_id) do update set quota = excluded.quota;
  _count := public.set_rrpp_access(_event_id, _ids, true);

  select count(*) into _after from public.tickets
  where event_id = _event_id and status <> 'anulado' and (rrpp_id is not null or kind = 'premio');
  if _after > _cap and _after > _before then
    raise exception 'tope_alcanzado';
  end if;
  return _count;
end;
$function$;

-- Cortesías: de 1 a 20 QR por envío, aunque la persona ya tenga. Solo organizadores: un RRPP transfiere los suyos.
CREATE OR REPLACE FUNCTION public.issue_invitations(_event_id uuid, _holder_name text, _holder_email text DEFAULT NULL::text, _holder_phone text DEFAULT NULL::text, _ticket_type_id uuid DEFAULT NULL::uuid, _quantity integer DEFAULT 1)
 RETURNS SETOF tickets
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _uid uuid := auth.uid();
  _name text := nullif(trim(regexp_replace(coalesce(_holder_name, ''), '\s+', ' ', 'g')), '');
  _email text := nullif(lower(trim(coalesce(_holder_email, ''))), '');
  _phone text := nullif(trim(coalesce(_holder_phone, '')), '');
  _user_id uuid;
begin
  if _uid is null or not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if _quantity is null or _quantity not between 1 and 20 then
    raise exception 'cantidad_invalida';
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

  if not exists (select 1 from public.events where id = _event_id) then
    raise exception 'evento_inexistente';
  end if;
  if _ticket_type_id is not null and not exists (
    select 1 from public.ticket_types where id = _ticket_type_id and event_id = _event_id and is_active
  ) then
    raise exception 'sector_invalido';
  end if;

  select id into _user_id from public.profiles where lower(email) = _email limit 1;

  return query
    insert into public.tickets (event_id, user_id, holder_name, holder_email, holder_phone, kind, ticket_type_id, issued_by)
    select _event_id, _user_id, _name, _email, _phone, 'invitacion', _ticket_type_id, _uid
    from generate_series(1, _quantity)
    returning *;
end;
$function$;
revoke execute on function public.issue_invitations(uuid, text, text, text, uuid, integer) from public, anon;
grant execute on function public.issue_invitations(uuid, text, text, text, uuid, integer) to authenticated;

-- La usa la versión anterior de la web.
create or replace function public.issue_invitation(_event_id uuid, _holder_name text, _holder_email text default null, _holder_phone text default null, _ticket_type_id uuid default null)
returns public.tickets
language sql
security definer
set search_path = ''
as $$
  select * from public.issue_invitations(_event_id, _holder_name, _holder_email, _holder_phone, _ticket_type_id, 1)
$$;

-- Los QR que se emiten juntos para una persona van en un solo mail.
alter table public.email_outbox add column ticket_ids uuid[];
comment on column public.email_outbox.ticket_ids is 'Invitaciones: todos los QR de este mail. ticket_id es el primero.';

drop trigger tickets_invitation_email on public.tickets;
create or replace function private.invitation_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    -- Los QR que se le entregan a un RRPP son suyos hasta que los transfiere: ahí sale el mail.
    -- La fecha de prueba se llena con mil invitaciones inventadas: ni se encolan.
    insert into public.email_outbox (kind, ticket_id, ticket_ids, to_email, dedupe_key, requested_by)
    select 'invitacion', x.ids[1], x.ids, x.holder_email, 'invitacion:' || x.ids[1], x.issued_by
    from (
      select array_agg(n.id order by n.id) as ids, n.holder_email, n.issued_by
      from new_tickets n
      join public.events e on e.id = n.event_id and not e.is_test
      where n.kind = 'invitacion' and n.status = 'valido' and n.holder_email is not null and not private.is_spare_qr(n)
      group by n.event_id, n.holder_email, n.issued_by
    ) x
    on conflict (dedupe_key) do nothing;
  exception when others then
    raise warning 'invitation_email: %', sqlerrm; -- nunca frena la invitación
  end;
  return null;
end;
$$;
create trigger tickets_invitation_email
after insert on public.tickets
referencing new table as new_tickets
for each statement
execute function private.invitation_email();

-- La entrada canjeada con puntos también es la normal.
CREATE OR REPLACE FUNCTION private.issue_reward_ticket(_redemption_id uuid, _event_id uuid)
 RETURNS tickets
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _r public.reward_redemptions;
  _event public.events;
  _profile public.profiles;
  _tt uuid;
  _ticket public.tickets;
begin
  select * into _r from public.reward_redemptions where id = _redemption_id for update;
  if not found or _r.kind <> 'entrada' or _r.status <> 'pendiente' or _r.ticket_id is not null then
    raise exception 'canje_no_disponible';
  end if;
  select * into _event from public.events where id = _event_id;
  if not found or _event.status <> 'publicado' or _event.is_locked or now() >= _event.starts_at + interval '3 hours' then
    raise exception 'fecha_no_disponible';
  end if;
  select * into _profile from public.profiles where id = _r.user_id;
  if _event.is_test <> _profile.is_test then
    raise exception 'fecha_no_disponible';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('emitir:' || _event_id::text, 0));

  if exists (
    select 1 from public.tickets t
    where t.event_id = _event_id and t.status <> 'anulado'
      and (t.user_id = _r.user_id or (_profile.email is not null and lower(t.holder_email) = lower(_profile.email)))
  ) then
    raise exception 'ya_tiene_qr';
  end if;
  if coalesce(private.free_qr_left(_event_id), 1) <= 0 then
    raise exception 'sin_cupo';
  end if;

  _tt := private.default_ticket_type(_event_id);

  insert into public.tickets (event_id, user_id, holder_name, holder_email, kind, ticket_type_id, issued_by)
  values (_event_id, _r.user_id, nullif(_profile.full_name, ''), _profile.email, 'premio', _tt, _r.user_id)
  returning * into _ticket;

  update public.reward_redemptions
  set status = 'usado', used_at = now(), event_id = _event_id, ticket_id = _ticket.id
  where id = _r.id;
  return _ticket;
end;
$function$;

-- También se transfieren las invitaciones. El QR propio del RRPP y los canjeados con puntos, no.
CREATE OR REPLACE FUNCTION public.transfer_ticket(_ticket_id uuid, _from uuid, _to_email text, _to_name text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _ticket public.tickets;
  _event public.events;
  _to public.profiles;
  _email text := lower(trim(coalesce(_to_email, '')));
begin
  -- Primero el pedido y después la entrada, igual que al devolver: así no se traban entre sí.
  perform 1 from public.orders where id = (select order_id from public.tickets where id = _ticket_id) for key share;
  select * into _ticket from public.tickets where id = _ticket_id for update;
  if not found or _ticket.user_id is distinct from _from 
     or not (_ticket.kind = 'invitacion' or (_ticket.kind = 'entrada' and _ticket.order_id is not null)) then
    raise exception 'entrada_no_transferible';
  end if;
  if _ticket.status <> 'valido' then
    raise exception 'entrada_no_valida';
  end if;
  select * into _event from public.events where id = _ticket.event_id;
  if _event.status = 'cancelado' then
    raise exception 'evento_cancelado';
  end if;
  if _event.starts_at < now() - interval '6 hours' then
    raise exception 'evento_pasado';
  end if;
  select * into _to from public.profiles where lower(email) = _email limit 1;
  if not found then
    -- En la fecha de prueba los mails son inventados: el QR va sin cuenta.
    if not (_event.is_test and _ticket.kind = 'invitacion') then
      raise exception 'destinatario_sin_cuenta';
    end if;
    _to.email := _email;
  end if;
  if _to.id = _from then
    raise exception 'mismo_destinatario';
  end if;

  update public.tickets
  set user_id = _to.id,
      holder_name = coalesce(nullif(trim(_to_name), ''), nullif(_to.full_name, ''), holder_name),
      holder_email = _to.email,
      holder_phone = null, -- era el de la persona anterior
      code = private.random_token(16),
      transferred_at = now()
  where id = _ticket.id;
  return jsonb_build_object('ticket_id', _ticket.id, 'to', _to.id);
end;
$function$;

-- Si el RRPP anula uno que transfirió, le vuelve como un QR nuevo para dárselo a otra persona.
CREATE OR REPLACE FUNCTION public.void_ticket(_ticket_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _ticket public.tickets;
begin
  -- El candado de la fecha va primero, en el mismo orden que al entregar.
  perform pg_advisory_xact_lock(hashtextextended('emitir:' || t.event_id::text, 0)) from public.tickets t where t.id = _ticket_id;
  select * into _ticket from public.tickets where id = _ticket_id for update;
  if not found then
    raise exception 'qr_inexistente';
  end if;
  if not (
    private.has_role('organizador')
    or (private.has_role('rrpp') and _ticket.issued_by = auth.uid() and _ticket.kind = 'invitacion')
  ) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if _ticket.status <> 'valido' then
    raise exception 'qr_no_anulable';
  end if;
  update public.tickets set status = 'anulado' where id = _ticket_id;
  if _ticket.rrpp_id = auth.uid() and exists (
    select 1 from public.rrpp_event_access a where a.event_id = _ticket.event_id and a.rrpp_id = _ticket.rrpp_id and a.enabled
  ) then
    perform private.add_rrpp_qrs(_ticket.event_id, _ticket.rrpp_id, 1);
  end if;
end;
$function$;

-- `in_hand`: los que tiene sin usar ni transferir, contando el suyo.
drop function public.rrpp_event_status();
CREATE OR REPLACE FUNCTION public.rrpp_event_status()
 RETURNS TABLE(event_id uuid, enabled boolean, quota integer, used integer, cap integer, cap_used integer, pass_code text, manager_name text, in_hand integer)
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
           (select m.full_name from public.profiles me join public.profiles m on m.id = me.manager_id where me.id = _uid),
           (select count(*) from public.tickets t
             where t.event_id = e.id and t.rrpp_id = _uid and t.user_id = _uid and t.status = 'valido')::integer
    from public.events e
    left join public.rrpp_event_access a on a.event_id = e.id and a.rrpp_id = _uid
    where e.status = 'publicado' and e.is_test = private.is_test_user() and e.starts_at >= now() - interval '12 hours'
    order by e.starts_at;
end;
$function$;
revoke execute on function public.rrpp_event_status() from public, anon;
grant execute on function public.rrpp_event_status() to authenticated;

-- `passed`: cuántos de los suyos ya transfirió.
drop function public.event_rrpp_board(uuid);
CREATE OR REPLACE FUNCTION public.event_rrpp_board(_event_id uuid)
 RETURNS TABLE(rrpp_id uuid, full_name text, email text, phone text, manager_id uuid, manager_name text, enabled boolean, extra integer, issued integer, used integer, story_1 boolean, story_2 boolean, passed integer)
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
           coalesce(c.issued, 0)::integer, coalesce(c.used, 0)::integer,
           exists (select 1 from public.rrpp_story_checks s where s.event_id = _event_id and s.rrpp_id = p.id and s.story = 1),
           exists (select 1 from public.rrpp_story_checks s where s.event_id = _event_id and s.rrpp_id = p.id and s.story = 2),
           coalesce(c.passed, 0)::integer
    from public.profiles p
    join public.user_roles r on r.user_id = p.id and r.role = 'rrpp'
    left join public.profiles m on m.id = p.manager_id
    join public.events e on e.id = _event_id
    left join public.rrpp_event_access a on a.event_id = _event_id and a.rrpp_id = p.id
    left join (
      select t.rrpp_id,
             count(*) filter (where t.status <> 'anulado') as issued,
             count(*) filter (where t.status = 'usado') as used,
             count(*) filter (where t.status <> 'anulado' and t.user_id is distinct from t.rrpp_id) as passed
      from public.tickets t
      where t.event_id = _event_id and t.rrpp_id is not null
      group by t.rrpp_id
    ) c on c.rrpp_id = p.id
    where p.is_test = e.is_test
    order by lower(p.full_name);
end;
$function$;
revoke execute on function public.event_rrpp_board(uuid) from public, anon;
grant execute on function public.event_rrpp_board(uuid) to authenticated;

-- Puerta: el azul (Acceso RRPP) no sale para sus invitados.
CREATE OR REPLACE FUNCTION public.door_sync(_event_id uuid, _since timestamp with time zone DEFAULT NULL::timestamp with time zone, _device uuid DEFAULT NULL::uuid, _tickets integer DEFAULT 0, _pending integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _uid uuid := auth.uid();
  _event public.events;
  _rows jsonb;
begin
  if _uid is null or not (private.has_role('acreditador') or private.has_role('organizador')) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform private.check_world(_event_id);
  select * into _event from public.events where id = _event_id;
  if not found then
    raise exception 'evento_inexistente';
  end if;

  if _device is not null then
    insert into public.door_devices (event_id, device, user_id, tickets, pending)
    values (_event_id, _device, _uid, greatest(coalesce(_tickets, 0), 0), greatest(coalesce(_pending, 0), 0))
    on conflict (event_id, device) do update
    set user_id = excluded.user_id, tickets = excluded.tickets, pending = excluded.pending, last_seen_at = now();
  end if;

  select jsonb_agg(jsonb_build_array(
           t.id,
           private.code_hash(t.code),
           coalesce(t.holder_name, p.full_name),
           tt.name,
           t.kind,
           t.status,
           t.used_at,
           t.kind = 'rrpp' or (not private.is_spare_qr(t) and exists (select 1 from public.user_roles r where r.user_id = t.user_id and r.role = 'rrpp')),
           case when i.id is null then null else private.short_name(i.full_name) end,
           t.order_position,
           (select jsonb_agg(o.code_hash) from private.ticket_old_codes o where o.ticket_id = t.id),
           -- Así un celular que no recibió la respuesta reconoce que el ingreso fue el suyo.
           case when t.status = 'usado' then (
             select left(s.client_id::text, 8) from public.access_scans s
             where s.ticket_id = t.id and s.result = 'permitido' and s.reason is null order by s.id desc limit 1
           ) end
         ))
  into _rows
  from public.tickets t
  left join public.profiles p on p.id = t.user_id
  left join public.ticket_types tt on tt.id = t.ticket_type_id
  left join public.profiles i on i.id = t.issued_by
  where t.event_id = _event_id
    and (_since is null or t.updated_at >= _since - interval '20 seconds');

  return jsonb_build_object(
    'now', clock_timestamp(),
    'cursor', now(),
    'full', _since is null,
    'status', _event.status,
    'opens_at', (select w.opens_at from private.door_window(_event_id) w),
    'closes_at', (select w.closes_at from private.door_window(_event_id) w),
    'total', (select count(*) from public.tickets where event_id = _event_id),
    'count', (select count(*) from public.access_scans where event_id = _event_id and result = 'permitido'),
    'tickets', coalesce(_rows, '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION private.door_check(_event_id uuid, _method scan_method, _value text, _client_id uuid, _device uuid, _offline boolean, _at timestamp with time zone, _code_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _uid uuid := auth.uid();
  _raw text := left(trim(coalesce(_value, '')), 300);
  _code text;
  _ticket public.tickets;
  _card public.nfc_cards;
  _pass uuid;
  _result public.scan_result := 'rechazado';
  _reason text;
  _person uuid;
  _holder text;
  _sector text;
  _kind text;
  _previous_at timestamptz;
  _other_event text;
  _scan_id bigint;
  _count integer;
  _new_attendance boolean;
  _points integer;
  _is_rrpp boolean := false;
  _season uuid;
  _rules public.points_rules;
  _when timestamptz := now();
  _response jsonb;
  _event_status public.event_status;
  _live boolean;
  _opens timestamptz;
  _closes timestamptz;
  _previous_by text;
  _previous_scan text;
  _prior record;
begin
  if _uid is null or not (private.has_role('acreditador') or private.has_role('organizador')) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform private.check_world(_event_id);
  select status into _event_status from public.events where id = _event_id;
  if not found then
    raise exception 'evento_inexistente';
  end if;
  select w.opens_at, w.closes_at into _opens, _closes from private.door_window(_event_id) w;
  if _offline then
    -- La hora del celular, sin dejar que un reloj mal puesto la saque de la noche. Se registra
    -- aunque llegue días después (un celular que se quedó sin batería): esa persona entró.
    _when := least(now(), _closes, greatest(coalesce(_at, now()), _opens));
    _live := now() >= _opens;
  else
    _live := now() between _opens and _closes;
  end if;

  -- Un reintento de la misma lectura espera a la primera y recibe la misma respuesta.
  if _client_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('lectura:' || _client_id::text, 0));
    select s.id, s.response, s.offline, s.result, s.reason into _prior from public.access_scans s where s.client_id = _client_id;
    if found and _offline and not _prior.offline and _prior.result = 'rechazado' and _prior.reason is distinct from 'deshecho' then
      -- La base lo había rechazado, pero esa respuesta nunca llegó y el celular lo dejó pasar con
      -- su lista: el rechazo queda en el historial y esta lectura se registra como lo que pasó.
      update public.access_scans set client_id = null where id = _prior.id;
    elsif _prior.id is not null then
      _response := _prior.response;
      select count(*) into _count from public.access_scans where event_id = _event_id and result = 'permitido';
      return coalesce(_response, '{}'::jsonb) || jsonb_build_object('count', _count, 'repeated', true);
    end if;
  end if;

  if _method in ('qr', 'manual') then
    -- Un QR de canje (premio) no es una entrada: lo resuelve deliver_reward.
    if _raw ~ '/canje/' or exists (select 1 from public.reward_redemptions where code = _raw) then
      select count(*) into _count from public.access_scans where event_id = _event_id and result = 'permitido';
      return jsonb_build_object('result', 'rechazado', 'reason', 'es_canje', 'count', _count);
    end if;

    if (_method = 'manual' or _offline) and _raw ~ '^ticket:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
      -- Elegido por nombre en la lista del celular (alguien que no puede mostrar el QR). Leído con
      -- la cámara no vale: cualquiera podría armar un QR con el número interno de una entrada.
      select * into _ticket from public.tickets where id = substr(_raw, 8)::uuid for update;
    else
      _code := regexp_replace(regexp_replace(_raw, '^.*/qr/', ''), '[?#/].*$', '');
      select * into _ticket from public.tickets where code = _code for update;
    end if;

    if _ticket.id is null then
      _reason := 'no_registrado';
      -- ¿Es el QR de alguien que ya pasó su entrada?
      select coalesce(t.holder_name, p.full_name) into _holder
      from private.ticket_old_codes o
      join public.tickets t on t.id = o.ticket_id
      left join public.profiles p on p.id = t.user_id
      where o.code_hash = private.code_hash(_code);
      if found then
        _reason := 'transferido';
      end if;
    else
      _person := _ticket.user_id;
      _kind := _ticket.kind::text;
      select coalesce(_ticket.holder_name, p.full_name) into _holder from public.profiles p where p.id = _ticket.user_id;
      _holder := coalesce(_holder, _ticket.holder_name);
      select name into _sector from public.ticket_types where id = _ticket.ticket_type_id;
      if _person is not null then
        -- De a una lectura por persona: su tarjeta y su pase leídos a la vez no entran los dos.
        perform pg_advisory_xact_lock(hashtextextended('persona:' || _event_id::text || ':' || _person::text, 0));
      end if;
      if _ticket.kind = 'rrpp' and _ticket.status = 'valido' then
        select s.created_at, left(s.client_id::text, 8) into _previous_at, _previous_scan
        from public.access_scans s
        where s.event_id = _event_id and s.user_id = _person and s.method = 'nfc' and s.result = 'permitido'
        order by s.created_at limit 1;
      end if;

      if _ticket.event_id <> _event_id then
        _previous_at := null;
        _reason := 'otro_evento';
        select name into _other_event from public.events where id = _ticket.event_id;
      elsif _event_status = 'cancelado' and not _offline then
        _previous_at := null;
        _reason := 'evento_cancelado';
      elsif _previous_at is not null and not _offline then
        -- El pase es para el RRPP: si ya entró con su tarjeta, no deja pasar a otra persona.
        _reason := 'ya_ingreso';
      elsif _previous_at is not null then
        -- Entró con la tarjeta y su pase pasó por un celular sin conexión: entraron dos.
        update public.tickets set status = 'usado', used_at = _when, used_by = _uid where id = _ticket.id and _live;
        _result := 'permitido';
        _reason := 'duplicado';
      elsif _ticket.status <> 'anulado' and _offline and _code_hash is not null and exists (
        select 1 from private.ticket_old_codes o where o.code_hash = _code_hash and o.ticket_id = _ticket.id
      ) then
        -- Entró con el QR de antes de pasar la entrada (el celular no se había enterado). La entrada
        -- es de la otra persona: si todavía no pasó, sigue valiendo.
        _result := 'permitido';
        _reason := 'qr_viejo';
        _previous_at := _ticket.used_at;
      elsif _ticket.status = 'valido' then
        if _live then
          update public.tickets set status = 'usado', used_at = _when, used_by = _uid where id = _ticket.id;
        end if;
        _result := 'permitido';
      elsif _offline then
        -- La persona ya pasó con la lista del celular, pero el QR ya se había usado (o anulado).
        _result := 'permitido';
        _reason := 'duplicado';
        _previous_at := _ticket.used_at;
      elsif _ticket.status = 'anulado' then
        _reason := 'anulado';
      else
        _reason := 'ya_usado';
        _previous_at := _ticket.used_at;
        -- Si esa lectura salió del mismo celular y nunca recibió la respuesta, sabe que es la misma persona.
        select left(s.client_id::text, 8) into _previous_scan from public.access_scans s
        where s.ticket_id = _ticket.id and s.result = 'permitido' and s.reason is null order by s.id desc limit 1;
      end if;
      if _previous_at is not null and _ticket.used_by is not null then
        select private.short_name(p.full_name) into _previous_by from public.profiles p where p.id = _ticket.used_by;
      end if;
    end if;

  else
    _code := upper(regexp_replace(_raw, '[^0-9A-Fa-f]', '', 'g'));
    if length(_code) < 8 or length(_code) % 2 = 1 then
      _reason := 'ilegible';
    else
      _code := rtrim(regexp_replace(_code, '(..)', '\1:', 'g'), ':');
      select * into _card from public.nfc_cards where uid = _code for update;
      _kind := 'tarjeta';

      if not found then
        _reason := 'no_registrada';
      elsif _card.status = 'bloqueada' then
        _reason := 'bloqueada';
        _person := _card.user_id;
      elsif _card.user_id is null then
        _reason := 'sin_asignar';
      else
        _person := _card.user_id;
        perform pg_advisory_xact_lock(hashtextextended('persona:' || _event_id::text || ':' || _person::text, 0));
        -- Una vez por noche: con la tarjeta o con su pase. Una entrada que compró para otra
        -- persona no cuenta (antes lo dejaba afuera si su invitado llegaba primero).
        select s.created_at, left(s.client_id::text, 8) into _previous_at, _previous_scan
        from public.access_scans s
        left join public.tickets t on t.id = s.ticket_id
        where s.event_id = _event_id and s.user_id = _person and s.result = 'permitido'
          and (s.method = 'nfc' or t.kind = 'rrpp')
        order by s.created_at limit 1;
        if _previous_at is not null then
          _reason := 'ya_ingreso';
        else
          _result := 'permitido';
          -- Su pase de esta fecha: si el celular lo dejó pasar con ese y todavía no lo mandó, se da cuenta.
          select t.id into _pass from public.tickets t
          where t.event_id = _event_id and t.user_id = _person and t.kind = 'rrpp' order by t.id limit 1;
        end if;
      end if;

      if _card.id is not null then
        update public.nfc_cards set last_tap_at = now() where id = _card.id;
        select full_name into _holder from public.profiles where id = _card.user_id;
        _sector := _card.label;
      end if;
    end if;
  end if;

  _is_rrpp := coalesce(_kind = 'rrpp', false)
    or (_person is not null and not coalesce(private.is_spare_qr(_ticket), false) and exists (select 1 from public.user_roles where user_id = _person and role = 'rrpp'));

  -- Una prueba (antes o después de la noche) contesta lo mismo, pero no anota ni gasta nada.
  if not _live then
    select count(*) into _count from public.access_scans where event_id = _event_id and result = 'permitido';
    return jsonb_build_object(
      'result', _result, 'reason', _reason, 'kind', _kind, 'holder', _holder, 'sector', _sector,
      'previous_at', _previous_at, 'previous_by', _previous_by, 'other_event', _other_event,
      'rrpp', _is_rrpp, 'ticket_id', _ticket.id, 'count', _count, 'test', true
    );
  end if;

  insert into public.access_scans (event_id, method, result, reason, ticket_id, card_id, user_id, raw_value, scanned_by, client_id, device, offline, created_at)
  values (_event_id, _method, _result, _reason, _ticket.id, _card.id, _person, _raw, _uid, _client_id, _device, _offline, _when)
  returning id into _scan_id;

  -- La primera entrada de la persona en la noche registra la asistencia (y sus puntos, por trigger).
  if _result = 'permitido' and _reason is null and _person is not null then
    insert into public.attendances (event_id, user_id, method, first_scan_id, created_at)
    values (_event_id, _person, _method, _scan_id, _when)
    on conflict do nothing
    returning true into _new_attendance;
  end if;

  -- Puntos por QR (nunca frenan la entrada).
  if _result = 'permitido' and _reason is null and _ticket.id is not null then
    begin
      _season := private.event_season(_event_id);
      select * into _rules from public.points_rules where id;
      if _season is not null then
        -- Otro QR de la misma cuenta que entra la misma noche (entradas compartidas).
        if _person is not null and _new_attendance is null and coalesce(_rules.qr_extra, 0) > 0 then
          insert into public.points_ledger (user_id, season_id, points, reason, event_id, ticket_id, note, created_by)
          values (_person, _season, _rules.qr_extra, 'qr_extra', _event_id, _ticket.id, 'Entró otro QR de tu cuenta', null)
          on conflict (ticket_id) where reason = 'qr_extra' do nothing;
        end if;
        -- Al RRPP, por su invitado que entró.
        if _ticket.kind = 'invitacion' and _ticket.rrpp_id is not null
           and _ticket.rrpp_id is distinct from _person and coalesce(_rules.invitado_rrpp, 0) > 0 then
          insert into public.points_ledger (user_id, season_id, points, reason, event_id, ticket_id, note, created_by)
          values (_ticket.rrpp_id, _season, _rules.invitado_rrpp, 'invitado_rrpp', _event_id, _ticket.id,
                  left('Entró ' || coalesce(nullif(_holder, ''), 'tu invitado'), 200), null)
          on conflict (ticket_id) where reason = 'invitado_rrpp' do nothing;
        end if;
      end if;
    exception when others then
      raise warning 'door_check puntos (%): %', _ticket.id, sqlerrm;
    end;
  end if;

  -- Puntos que sumó la persona con esta entrada.
  if _result = 'permitido' and _reason is null and _person is not null then
    select nullif(coalesce(sum(points), 0), 0)::integer into _points
    from public.points_ledger
    where user_id = _person and created_at = now()
      and reason in ('asistencia', 'racha', 'asistencia_perfecta', 'qr_extra');
  end if;

  _response := jsonb_build_object(
    'result', _result,
    'reason', _reason,
    'kind', _kind,
    'holder', _holder,
    'sector', _sector,
    'previous_at', _previous_at,
    'previous_by', _previous_by,
    'previous_scan', _previous_scan,
    'other_event', _other_event,
    'points', _points,
    'rrpp', _is_rrpp,
    'ticket_id', _ticket.id,
    'pass', _pass
  );
  if _client_id is not null then
    update public.access_scans set response = _response where id = _scan_id;
  end if;

  select count(*) into _count from public.access_scans where event_id = _event_id and result = 'permitido';
  return _response || jsonb_build_object('count', _count);
end;
$function$;

-- Fecha de prueba: el RRPP de prueba recibe 5, como uno de verdad.
CREATE OR REPLACE FUNCTION private.fill_test_event(_event_id uuid, _by uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _general uuid;
  _vip uuid;
  _rrpp uuid[] := '{}';
  _tester uuid;
  _client uuid;
  _i integer;
  _buyer uuid;
  _order uuid;
  _type uuid;
  _type_name text;
  _price numeric;
  _full integer;
  _friend integer;
  _fee numeric;
  _friend_fee numeric;
  _total numeric;
  _at timestamptz;
  _season uuid := private.current_season();
begin
  select id into _general from public.ticket_types where event_id = _event_id and name = 'General';
  select id into _vip from public.ticket_types where event_id = _event_id and name = 'VIP +25';

  _tester := private.test_account('rrpp@prueba.invalid', 'RRPP de prueba', 'rrpp', _by);
  perform private.test_account('puerta@prueba.invalid', 'Acreditador de prueba', 'acreditador');
  _client := private.test_account('cliente@prueba.invalid', 'Cliente de prueba', 'cliente');
  for _i in 1..8 loop
    _rrpp := _rrpp || private.test_account('rrpp' || _i || '@prueba.invalid', private.test_name(_i * 5), 'rrpp', _by);
  end loop;

  insert into public.rrpp_event_access (event_id, rrpp_id, enabled, extra, quota, updated_by)
  select _event_id, x, true, 0, case when x = _tester then 5 else 150 end, _by from unnest(_rrpp || _tester) x;
  insert into public.tickets (event_id, user_id, holder_name, holder_email, kind, rrpp_id, issued_by, created_at)
  select _event_id, p.id, p.full_name, p.email, 'rrpp', p.id, _by, now() - interval '12 days'
  from public.profiles p where p.id = any(_rrpp || _tester);
  perform private.fill_rrpp_qrs(_event_id, _tester);

  -- 80 compras de 1, 40 de 2 y 10 de 4 = 200 entradas.
  for _i in 1..130 loop
    _buyer := private.test_account('comprador' || _i || '@prueba.invalid', private.test_name(_i * 3 + 1), 'cliente');
    _type := case when _i % 6 = 0 and _vip is not null then _vip else _general end;
    select tt.name, tt.price into _type_name, _price from public.ticket_types tt where tt.id = _type;
    _full := case when _i <= 80 then 1 when _i <= 120 then 2 else 4 end;
    _friend := 0;
    if _type = _general and _full > 1 and _i % 3 = 0 then
      _friend := _full / 2;
      _full := _full - _friend;
    end if;
    _fee := round(_price * 5 / 100);
    _friend_fee := round(round(_price / 2) * 5 / 100);
    _total := _full * (_price + _fee) + _friend * (_price - round(_price / 2) + _friend_fee);
    _at := now() - interval '3 hours' - ((_i * 37) % 280) * interval '1 hour';
    insert into public.orders (user_id, event_id, kind, status, total, service_fee, currency, created_at, paid_at)
    values (_buyer, _event_id, 'entradas', 'pagado', _total, _full * _fee + _friend * _friend_fee, 'ARS', _at, _at + interval '2 minutes')
    returning id into _order;
    insert into public.order_items (order_id, ticket_type_id, name, quantity, unit_price, service_fee)
    values (_order, _type, _type_name, _full, _price, _fee);
    if _friend > 0 then
      insert into public.order_items (order_id, ticket_type_id, name, quantity, unit_price, service_fee)
      values (_order, _type, _type_name || ' · ticket amigo', _friend, _price - round(_price / 2), _friend_fee);
    end if;
    insert into public.payments (order_id, user_id, provider, provider_payment_id, status, status_detail, amount, currency, raw)
    values (_order, _buyer, 'mercadopago', 'prueba-' || _order, 'aprobado', 'accredited', _total, 'ARS', '{"prueba": true}');
    insert into public.tickets (event_id, user_id, holder_name, holder_email, kind, ticket_type_id, order_id, issued_by, created_at)
    select _event_id, p.id, p.full_name, p.email, 'entrada', _type, _order, null, _at + interval '2 minutes'
    from public.profiles p, generate_series(1, _full + _friend) where p.id = _buyer;
  end loop;

  insert into public.tickets (event_id, holder_name, holder_email, kind, ticket_type_id, rrpp_id, issued_by, created_at)
  select _event_id, private.test_name(n * 11 + n / 29), 'invitado' || n || '@prueba.invalid', 'invitacion', _general,
         _rrpp[1 + n % 8], _rrpp[1 + n % 8], now() - interval '2 hours' - ((n * 53) % 230) * interval '1 hour'
  from generate_series(1, 1000) n;
  -- Cinco anuladas, para probar ese aviso en la puerta.
  insert into public.tickets (event_id, holder_name, holder_email, kind, ticket_type_id, rrpp_id, issued_by, status, created_at)
  select _event_id, private.test_name(n * 13), 'anulado' || n || '@prueba.invalid', 'invitacion', _general, _rrpp[1], _rrpp[1], 'anulado', now() - interval '1 day'
  from generate_series(1, 5) n;

  if _season is not null then
    insert into public.points_ledger (user_id, season_id, points, reason, note, created_by)
    values (_client, _season, 500, 'ajuste', 'Puntos de prueba', _by);
  end if;
end;
$function$;

-- A quienes ya se los habían entregado para una fecha que no pasó: se les crean los que les faltan.
do $$
begin
  perform private.fill_rrpp_qrs(a.event_id, a.rrpp_id)
  from public.rrpp_event_access a
  join public.events e on e.id = a.event_id
  where a.enabled and not e.is_test and e.status <> 'cancelado' and e.starts_at > now();
end;
$$;
