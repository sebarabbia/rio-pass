-- 1) QR de temporada: cada RRPP tiene un solo QR, el mismo para todas las fechas. Entra una vez por fecha.
-- 2) Tipos de ticket: «venta» (la web) y «cortesia» (sin cargo), con hora límite y multa por llegar tarde.

-- ---------------------------------------------------------------- Tipos de ticket

create type public.ticket_type_kind as enum ('venta', 'cortesia');

alter table public.ticket_types
  add column kind public.ticket_type_kind not null default 'venta',
  add column valid_until time,
  add column late_fee numeric(12, 2);

comment on column public.ticket_types.kind is 'venta: se compra en la web. cortesia: sin cargo, solo la entrega un organizador o un RRPP.';
comment on column public.ticket_types.valid_until is 'Hasta qué hora de esa noche entra sin pagar (hora argentina). null: toda la noche.';
comment on column public.ticket_types.late_fee is 'Multa por llegar después de valid_until.';

alter table public.ticket_types
  add constraint ticket_types_cortesia_sin_cargo check (kind = 'venta' or (price = 0 and friend_percent is null)),
  add constraint ticket_types_hora_y_multa check ((valid_until is null) = (late_fee is null) and (late_fee is null or late_fee > 0));

grant select (kind, valid_until, late_fee) on public.ticket_types to anon, authenticated;

-- Las dos cortesías que tiene toda fecha. La tercera, la de RRPP, es el QR de temporada.
create function private.add_courtesy_types(_event_id uuid)
returns void language sql security definer set search_path = '' as $$
  insert into public.ticket_types (event_id, name, kind, price, sort_order, valid_until, late_fee)
  select _event_id, x.name, 'cortesia', 0, x.sort_order, '02:30', 5000
  from (values ('Cortesía General', 100), ('Cortesía +25', 101)) x(name, sort_order)
  where not exists (select 1 from public.ticket_types tt where tt.event_id = _event_id and tt.kind = 'cortesia')
$$;

/* El momento en que vence: la primera vez que se hace esa hora después de abrir. */
create function private.late_from(_starts_at timestamptz, _until time)
returns timestamptz language sql stable set search_path = '' as $$
  select case when _until is null then null else
    (d.local::date + _until + case when _until <= d.local::time then interval '1 day' else interval '0' end)
      at time zone 'America/Argentina/Buenos_Aires' end
  from (select _starts_at at time zone 'America/Argentina/Buenos_Aires' as local) d
$$;

/* Multa de esa entrada a esa hora (null: entra sin pagar). El QR de RRPP y las canjeadas con puntos valen toda la noche. */
create function private.ticket_late_fee(_t public.tickets, _at timestamptz)
returns numeric language sql stable security definer set search_path = '' as $$
  select tt.late_fee
  from public.ticket_types tt
  join public.events e on e.id = tt.event_id
  where tt.id = _t.ticket_type_id and _t.kind not in ('rrpp', 'premio')
    and _at >= private.late_from(e.starts_at, tt.valid_until)
$$;

alter table public.access_scans add column late_fee numeric(12, 2);
comment on column public.access_scans.late_fee is 'Multa que correspondía cobrar en esa entrada por llegar tarde.';

-- ---------------------------------------------------------------- QR de temporada

create table public.rrpp_passes (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  season_id  uuid references public.seasons (id) on delete cascade,
  code       text not null unique default private.random_token(16),
  created_at timestamptz not null default now(),
  unique nulls not distinct (user_id, season_id)
);
comment on table public.rrpp_passes is 'El QR único de cada RRPP por temporada (season_id null: la fecha de prueba). Por fecha sigue habiendo un ticket kind=rrpp: ahí queda si entró.';
create index rrpp_passes_season_id_idx on public.rrpp_passes (season_id);

alter table public.rrpp_passes enable row level security;
revoke all on public.rrpp_passes from anon, authenticated;
grant select on public.rrpp_passes to authenticated;
-- Solo la persona: ni el organizador ve el QR de otro.
create policy "rrpp_passes: solo el propio" on public.rrpp_passes for select to authenticated
  using (user_id = (select auth.uid()));

/* Deja listo el QR de ese RRPP en esa fecha. Con _again, también si antes se le había anulado. */
create function private.ensure_rrpp_pass(_event_id uuid, _user_id uuid, _again boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (
    select 1 from public.events e
    join public.profiles p on p.id = _user_id and p.is_test = e.is_test
    join public.user_roles r on r.user_id = p.id and r.role = 'rrpp'
    where e.id = _event_id
  ) then
    return;
  end if;
  insert into public.rrpp_passes (user_id, season_id) values (_user_id, private.event_season(_event_id))
  on conflict do nothing;
  insert into public.tickets (event_id, user_id, holder_name, holder_email, kind, rrpp_id, issued_by)
  select _event_id, p.id, nullif(p.full_name, ''), p.email, 'rrpp', p.id, auth.uid()
  from public.profiles p
  where p.id = _user_id and not exists (
    select 1 from public.tickets t
    where t.event_id = _event_id and t.user_id = _user_id and t.kind = 'rrpp' and (not _again or t.status <> 'anulado')
  )
  on conflict do nothing;
end;
$$;

/* Se hizo RRPP: su QR queda habilitado solo, en todas las fechas que vienen. Dejó de serlo: no entra más con ese. */
create function private.rrpp_role_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform private.ensure_rrpp_pass(e.id, new.user_id)
    from public.events e
    where e.status = 'publicado' and e.starts_at > now() - interval '12 hours';
  else
    update public.tickets t set status = 'anulado'
    from public.events e
    where e.id = t.event_id and e.starts_at > now() - interval '12 hours'
      and t.user_id = old.user_id and t.kind = 'rrpp' and t.status = 'valido';
  end if;
  return null;
end;
$$;
create trigger user_roles_rrpp_new after insert on public.user_roles
  for each row when (new.role = 'rrpp') execute function private.rrpp_role_changed();
create trigger user_roles_rrpp_gone after delete on public.user_roles
  for each row when (old.role = 'rrpp') execute function private.rrpp_role_changed();

/* Una fecha publicada les queda habilitada a todos los RRPP. */
create function private.event_rrpp_passes()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'publicado' and new.starts_at > now() - interval '12 hours' then
    perform private.ensure_rrpp_pass(new.id, r.user_id, false) from public.user_roles r where r.role = 'rrpp';
    if tg_op = 'UPDATE' and (new.season_id, new.starts_at) is distinct from (old.season_id, old.starts_at) then
      -- Con otra temporada el QR es otro: los celulares de la puerta vuelven a bajar esas filas.
      update public.tickets set updated_at = now() where event_id = new.id and kind = 'rrpp';
    end if;
  end if;
  return null;
end;
$$;
create trigger events_rrpp_passes_new after insert on public.events
  for each row execute function private.event_rrpp_passes();
create trigger events_rrpp_passes after update of status, season_id, starts_at on public.events
  for each row when ((new.status, new.season_id, new.starts_at) is distinct from (old.status, old.season_id, old.starts_at))
  execute function private.event_rrpp_passes();

/* Lo que se ve al abrir el QR de temporada (/qr/<código>). También lo encuentra por el código de una de sus fechas. */
create function public.get_rrpp_pass(_code text)
returns table (code text, holder_name text, season_name text, active boolean, dates jsonb)
language sql stable security definer set search_path = '' as $$
  with pass as (
    select x.* from public.rrpp_passes x where x.code = _code
    union all
    select x.* from public.tickets t
    join public.rrpp_passes x on x.user_id = t.user_id and x.season_id is not distinct from private.event_season(t.event_id)
    where t.code = _code and t.kind = 'rrpp'
    limit 1
  )
  select p.code, pr.full_name, s.name,
         exists (select 1 from public.user_roles r where r.user_id = p.user_id and r.role = 'rrpp'),
         coalesce((
           select jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name, 'starts_at', e.starts_at, 'status', t.status, 'used_at', t.used_at) order by e.starts_at)
           from public.tickets t
           join public.events e on e.id = t.event_id
           where t.user_id = p.user_id and t.kind = 'rrpp' and t.status <> 'anulado' and e.status = 'publicado'
             and private.event_season(e.id) is not distinct from p.season_id
         ), '[]'::jsonb)
  from pass p
  join public.profiles pr on pr.id = p.user_id
  left join public.seasons s on s.id = p.season_id
$$;
revoke all on function public.get_rrpp_pass(text) from public;
grant execute on function public.get_rrpp_pass(text) to anon, authenticated, service_role;

-- El mail sale cuando le entregan los QR de la fecha, no por cada fecha que se habilita sola.
drop trigger tickets_rrpp_delivery_email on public.tickets;
drop function private.rrpp_delivery_email();

create function private.queue_delivery_mail(_event_id uuid, _rrpp_id uuid, _by uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.email_outbox (kind, ticket_id, to_email, dedupe_key, requested_by)
  select 'entrega', t.id, t.holder_email, 'entrega:' || t.id, _by
  from public.tickets t
  where t.event_id = _event_id and t.user_id = _rrpp_id and t.kind = 'rrpp' and t.status = 'valido' and t.holder_email is not null
  on conflict (dedupe_key) do nothing;
exception when others then
  raise warning 'queue_delivery_mail (%, %): %', _event_id, _rrpp_id, sqlerrm; -- nunca frena la entrega
end;
$$;

revoke all on function private.add_courtesy_types(uuid), private.late_from(timestamptz, time), private.ticket_late_fee(public.tickets, timestamptz),
  private.ensure_rrpp_pass(uuid, uuid, boolean), private.rrpp_role_changed(), private.event_rrpp_passes(),
  private.queue_delivery_mail(uuid, uuid, uuid) from public;

-- ---------------------------------------------------------------- Funciones que cambian

CREATE OR REPLACE FUNCTION private.default_ticket_type(_event_id uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select tt.id from public.ticket_types tt
  where tt.event_id = _event_id and tt.is_active
  order by tt.kind = 'cortesia' desc, tt.name ~* 'vip|\+ ?25', tt.sort_order, tt.name
  limit 1
$function$;

CREATE OR REPLACE FUNCTION private.ticket_type_on_sale(_tt ticket_types, _event events)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select _event.status = 'publicado'
     and _tt.is_active
     and _tt.kind = 'venta'
     and _tt.price > 0
     and not _tt.sale_paused
     and now() >= coalesce(_tt.sales_start_at, '-infinity'::timestamptz)
     and now() < coalesce(_tt.sales_end_at, _event.starts_at + interval '4 hours')
$function$;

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
    select 1 from public.ticket_types where id = _ticket_type_id and event_id = _event_id and is_active and kind = 'cortesia'
  ) then
    raise exception 'sector_invalido';
  end if;

  select id into _user_id from public.profiles where lower(email) = _email limit 1;

  return query
    insert into public.tickets (event_id, user_id, holder_name, holder_email, holder_phone, kind, ticket_type_id, issued_by)
    select _event_id, _user_id, _name, _email, _phone, 'invitacion', coalesce(_ticket_type_id, private.default_ticket_type(_event_id)), _uid
    from generate_series(1, _quantity)
    returning *;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_user_profile(_user_id uuid, _profile app_role)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if _user_id = auth.uid() and _profile <> 'organizador' then
    raise exception 'no_podes_quitarte';
  end if;
  if not exists (select 1 from public.profiles where id = _user_id) then
    raise exception 'usuario_inexistente';
  end if;
  if (select p.is_test from public.profiles p where p.id = _user_id) then
    raise exception 'cuenta_de_prueba';
  end if;

  delete from public.user_roles where user_id = _user_id and role not in ('cliente', _profile);
  insert into public.user_roles (user_id, role) values (_user_id, 'cliente') on conflict do nothing;
  if _profile <> 'cliente' then
    insert into public.user_roles (user_id, role) values (_user_id, _profile) on conflict do nothing;
  end if;

  -- Un RRPP nuevo queda a cargo de quien lo dio de alta; los demás perfiles no tienen responsable.
  update public.profiles
  set manager_id = case when _profile = 'rrpp' then coalesce(manager_id, auth.uid()) else null end
  where id = _user_id;
end;
$function$;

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
      perform private.ensure_rrpp_pass(_event_id, _id);
      perform private.fill_rrpp_qrs(_event_id, _id);
      perform private.queue_delivery_mail(_event_id, _id, auth.uid());
    else
      -- El suyo es de toda la temporada: se le sacan solo los que tenía para invitar.
      update public.tickets
      set status = 'anulado'
      where event_id = _event_id and user_id = _id and rrpp_id = _id and kind = 'invitacion' and status = 'valido';
    end if;
    _count := _count + 1;
  end loop;
  return _count;
end;
$function$;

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
           (select count(*) from public.tickets t where t.event_id = e.id and t.rrpp_id = _uid and t.status <> 'anulado'
             and (t.kind <> 'rrpp' or coalesce(a.enabled, false)))::integer,
           e.rrpp_total_cap,
           (select count(*) from public.tickets t where t.event_id = e.id and (t.rrpp_id is not null or t.kind = 'premio') and t.status <> 'anulado')::integer,
           (select x.code from public.rrpp_passes x
             where x.user_id = _uid and x.season_id is not distinct from private.event_season(e.id)
               and exists (select 1 from public.tickets t where t.event_id = e.id and t.user_id = _uid and t.kind = 'rrpp' and t.status <> 'anulado')),
           m.full_name,
           (select count(*) from public.tickets t
             where t.event_id = e.id and t.rrpp_id = _uid and t.user_id = _uid and t.status = 'valido'
               and (t.kind <> 'rrpp' or coalesce(a.enabled, false)))::integer,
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
           (coalesce(c.issued, 0) + case when coalesce(a.enabled, false) then coalesce(c.own, 0) else 0 end)::integer, coalesce(c.used, 0)::integer,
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
             count(*) filter (where t.status <> 'anulado' and t.kind <> 'rrpp') as issued,
             count(*) filter (where t.status <> 'anulado' and t.kind = 'rrpp') as own,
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

CREATE OR REPLACE FUNCTION public.event_going_counts(_event_ids uuid[])
 RETURNS TABLE(event_id uuid, going integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select t.event_id, count(*)::integer
  from public.tickets t
  join public.events e on e.id = t.event_id and e.status = 'publicado'
  where t.event_id = any(_event_ids) and t.status <> 'anulado'
    and t.kind <> 'rrpp' -- el de los RRPP se habilita solo: no dice que vayan
  group by t.event_id
$function$;

CREATE OR REPLACE FUNCTION public.event_live_numbers(_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return (
    with t as (
      select tk.status, tk.order_id is not null as paid, tk.kind = 'rrpp' as pass
      from public.tickets tk where tk.event_id = _event_id and tk.status <> 'anulado'
    ),
    s as (
      select sc.id, sc.created_at, sc.result, sc.method, sc.ticket_id, sc.user_id, sc.late_fee
      from public.access_scans sc where sc.event_id = _event_id
    )
    select jsonb_build_object(
      'now', clock_timestamp(),
      'live', private.event_live(_event_id),
      'inside', (select count(*) from s where result = 'permitido'),
      'last_10', (select count(*) from s where result = 'permitido' and created_at > now() - interval '10 minutes'),
      'rejected', (select count(*) from s where result = 'rechazado'),
      'late', (select jsonb_build_object('count', count(*), 'total', coalesce(sum(late_fee), 0)) from s where result = 'permitido' and late_fee is not null),
      'paid', jsonb_build_object('total', (select count(*) from t where paid), 'used', (select count(*) from t where paid and status = 'usado')),
      'free', jsonb_build_object('total', (select count(*) from t where not paid and not pass), 'used', (select count(*) from t where not paid and not pass and status = 'usado')),
      'rrpp', jsonb_build_object('total', (select count(*) from t where pass), 'used', (select count(*) from t where pass and status = 'usado')),
      'prizes', (select count(*) from public.reward_redemptions r where r.event_id = _event_id and r.status = 'entregado'),
      'last', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', x.id, 'at', x.created_at, 'name', coalesce(tk.holder_name, nullif(p.full_name, ''), 'Sin nombre'),
                 'sector', tt.name, 'paid', tk.order_id is not null) order by x.id desc)
        from (select * from s where result = 'permitido' order by id desc limit 8) x
        left join public.tickets tk on tk.id = x.ticket_id
        left join public.ticket_types tt on tt.id = tk.ticket_type_id
        left join public.profiles p on p.id = x.user_id
      ), '[]'::jsonb)
    )
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.event_dashboard(_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _tz constant text := 'America/Argentina/Buenos_Aires';
  _event public.events;
  _result jsonb;
begin
  if not private.has_role('organizador'::public.app_role) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;

  select * into _event from public.events where id = _event_id;
  if not found then
    return null;
  end if;

  with t as (
    select tk.*,
           case when tk.order_id is not null then 'compra'
                when tk.kind = 'rrpp' then 'pase'
                when tk.kind = 'premio' then 'premio'
                when tk.rrpp_id is not null then 'rrpp'
                else 'organizador' end as origin
    from public.tickets tk
    where tk.event_id = _event_id
  ),
  live as (select * from t where status <> 'anulado'),
  scans as (select * from public.access_scans s where s.event_id = _event_id)
  select jsonb_build_object(
    'capacity', _event.capacity,
    'rrpp_total_cap', _event.rrpp_total_cap,
    'starts_at', _event.starts_at,
    'ends_at', _event.ends_at,
    'tickets', (
      select jsonb_build_object(
        'issued', count(*) filter (where status <> 'anulado'),
        'valid', count(*) filter (where status = 'valido'),
        'used', count(*) filter (where status = 'usado'),
        'void', count(*) filter (where status = 'anulado')
      ) from t
    ),
    'by_origin', (
      select jsonb_build_object(
        'compra', count(*) filter (where origin = 'compra'),
        'organizador', count(*) filter (where origin = 'organizador'),
        'rrpp', count(*) filter (where origin = 'rrpp'),
        'pase', count(*) filter (where origin = 'pase'),
        'premio', count(*) filter (where origin = 'premio')
      ) from live
    ),
    'by_sector', coalesce((
      select jsonb_agg(jsonb_build_object(
               'ticket_type_id', tt.id,
               'name', tt.name,
               'quantity', tt.quantity,
               'active', tt.is_active,
               'compra', coalesce(c.compra, 0),
               'organizador', coalesce(c.organizador, 0),
               'rrpp', coalesce(c.rrpp, 0),
               'pase', coalesce(c.pase, 0),
               'premio', coalesce(c.premio, 0),
               'used', coalesce(c.used, 0)
             ) order by tt.sort_order, tt.name)
      from public.ticket_types tt
      left join (
        select ticket_type_id,
               count(*) filter (where origin = 'compra') as compra,
               count(*) filter (where origin = 'organizador') as organizador,
               count(*) filter (where origin = 'rrpp') as rrpp,
               count(*) filter (where origin = 'pase') as pase,
               count(*) filter (where origin = 'premio') as premio,
               count(*) filter (where status = 'usado') as used
        from live group by ticket_type_id
      ) c on c.ticket_type_id = tt.id
      where tt.event_id = _event_id and (tt.is_active or c.ticket_type_id is not null)
    ), '[]'::jsonb),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'compra', d.compra, 'organizador', d.organizador, 'rrpp', d.rrpp, 'premio', d.premio) order by d.day)
      from (
        select (created_at at time zone _tz)::date as day,
               count(*) filter (where origin = 'compra') as compra,
               count(*) filter (where origin = 'organizador') as organizador,
               count(*) filter (where origin = 'rrpp') as rrpp,
               count(*) filter (where origin = 'premio') as premio
        from live group by 1
      ) d
    ), '[]'::jsonb),
    'revenue', (
      select jsonb_build_object('total', coalesce(sum(o.total), 0), 'fee', coalesce(sum(o.service_fee), 0), 'orders', count(*))
      from public.orders o
      where o.event_id = _event_id and o.kind = 'entradas' and o.status = 'pagado'
    ),
    'revenue_by_day', coalesce((
      select jsonb_agg(jsonb_build_object('day', r.day, 'amount', r.amount) order by r.day)
      from (
        select (coalesce(o.paid_at, o.created_at) at time zone _tz)::date as day, sum(o.total) as amount
        from public.orders o
        where o.event_id = _event_id and o.kind = 'entradas' and o.status = 'pagado'
        group by 1
      ) r
    ), '[]'::jsonb),
    'door', (
      select jsonb_build_object(
        'allowed', count(*) filter (where result = 'permitido'),
        'rejected', count(*) filter (where result = 'rechazado'),
        'qr', count(*) filter (where result = 'permitido' and method in ('qr', 'manual')),
        'nfc', count(*) filter (where result = 'permitido' and method = 'nfc'),
        'late', count(*) filter (where result = 'permitido' and late_fee is not null),
        'late_total', coalesce(sum(late_fee) filter (where result = 'permitido'), 0)
      ) from scans
    ),
    'entries_by_slot', coalesce((
      select jsonb_agg(jsonb_build_object('slot', to_char(e.slot, 'YYYY-MM-DD"T"HH24:MI'), 'count', e.n) order by e.slot)
      from (
        select date_bin('30 minutes', created_at at time zone _tz, timestamp '2000-01-01') as slot, count(*) as n
        from scans where result = 'permitido'
        group by 1
      ) e
    ), '[]'::jsonb),
    'top_rrpp', coalesce((
      select jsonb_agg(jsonb_build_object('rrpp_id', x.rrpp_id, 'full_name', x.full_name, 'issued', x.issued, 'used', x.used) order by x.issued desc, x.used desc, x.full_name)
      from (
        select l.rrpp_id, coalesce(nullif(p.full_name, ''), p.email, 'Sin nombre') as full_name,
               count(*) as issued, count(*) filter (where l.status = 'usado') as used
        from live l
        left join public.profiles p on p.id = l.rrpp_id
        where l.origin = 'rrpp'
        group by l.rrpp_id, p.full_name, p.email
        order by count(*) desc, count(*) filter (where l.status = 'usado') desc
        limit 8
      ) x
    ), '[]'::jsonb),
    'rewards', (
      select jsonb_build_object(
        'redeemed', count(*) filter (where r.status <> 'cancelado' and r.points > 0),
        'delivered', count(*) filter (where r.status = 'entregado' and r.event_id = _event_id)
      )
      from public.reward_redemptions r
      where r.event_id = _event_id
    )
  ) into _result;

  return _result;
end;
$function$;

drop function public.get_ticket_by_code(text);
CREATE OR REPLACE FUNCTION public.get_ticket_by_code(_code text)
 RETURNS TABLE(kind ticket_kind, status ticket_status, holder_name text, sector text, used_at timestamp with time zone, event_name text, event_slug text, event_starts_at timestamp with time zone, event_venue text, event_flyer_path text, event_status event_status, order_position integer, order_tickets integer, late_from timestamp with time zone, late_fee numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select t.kind, t.status, coalesce(t.holder_name, p.full_name), tt.name, t.used_at,
         e.name, e.slug, e.starts_at, e.venue, coalesce(e.flyer_path, e.flyer_square_path),
         e.status, t.order_position,
         (select count(*) from public.tickets x where x.order_id = t.order_id)::integer,
         case when t.kind not in ('rrpp', 'premio') then private.late_from(e.starts_at, tt.valid_until) end,
         case when t.kind not in ('rrpp', 'premio') then tt.late_fee end
  from public.tickets t
  join public.events e on e.id = t.event_id
  left join public.ticket_types tt on tt.id = t.ticket_type_id
  left join public.profiles p on p.id = t.user_id
  where t.code = _code
  limit 1;
$function$;

revoke all on function public.get_ticket_by_code(text) from public;
grant execute on function public.get_ticket_by_code(text) to anon, authenticated, service_role;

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
  _season_pass public.rrpp_passes;
  _late_fee numeric;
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
      -- El QR de temporada de un RRPP vale para la fecha que se está controlando: se busca su ticket de hoy.
      select * into _season_pass from public.rrpp_passes where code = _code;
      if _season_pass.id is not null and _season_pass.season_id is not distinct from private.event_season(_event_id) then
        if not exists (select 1 from public.tickets t where t.event_id = _event_id and t.user_id = _season_pass.user_id and t.kind = 'rrpp') then
          perform private.ensure_rrpp_pass(_event_id, _season_pass.user_id);
        end if;
        select * into _ticket from public.tickets t
        where t.event_id = _event_id and t.user_id = _season_pass.user_id and t.kind = 'rrpp'
        order by t.status = 'anulado', t.created_at desc limit 1 for update;
      else
        select * into _ticket from public.tickets where code = _code for update;
      end if;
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
      elsif _season_pass.id is not null then
        -- De otra temporada, o ya no es RRPP.
        _reason := 'anulado';
        _kind := 'rrpp';
        select p.full_name into _holder from public.profiles p where p.id = _season_pass.user_id;
      end if;
    else
      -- Uno que el RRPP no transfirió lo usa un invitado: entra, pero no es la asistencia del RRPP.
      _person := case when private.is_spare_qr(_ticket) then null else _ticket.user_id end;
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

  -- Llegó tarde: entra igual, pero en la puerta se le cobra la multa. Si ya había entrado, vale la hora en que entró.
  if _ticket.id is not null and (_result = 'permitido' or _reason = 'ya_usado') then
    _late_fee := private.ticket_late_fee(_ticket, case when _reason = 'ya_usado' then _ticket.used_at else _when end);
  end if;

  _is_rrpp := coalesce(_kind = 'rrpp', false)
    or (_person is not null and not coalesce(private.is_spare_qr(_ticket), false) and exists (select 1 from public.user_roles where user_id = _person and role = 'rrpp'));

  -- Una prueba (antes o después de la noche) contesta lo mismo, pero no anota ni gasta nada.
  if not _live then
    select count(*) into _count from public.access_scans where event_id = _event_id and result = 'permitido';
    return jsonb_build_object(
      'result', _result, 'reason', _reason, 'kind', _kind, 'holder', _holder, 'sector', _sector,
      'previous_at', _previous_at, 'previous_by', _previous_by, 'other_event', _other_event,
      'rrpp', _is_rrpp, 'ticket_id', _ticket.id, 'late_fee', _late_fee, 'count', _count, 'test', true
    );
  end if;

  insert into public.access_scans (event_id, method, result, reason, ticket_id, card_id, user_id, raw_value, scanned_by, client_id, device, offline, created_at, late_fee)
  values (_event_id, _method, _result, _reason, _ticket.id, _card.id, _person, _raw, _uid, _client_id, _device, _offline, _when, case when _result = 'permitido' then _late_fee end)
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
    'late_fee', _late_fee,
    'pass', _pass
  );
  if _client_id is not null then
    update public.access_scans set response = _response where id = _scan_id;
  end if;

  select count(*) into _count from public.access_scans where event_id = _event_id and result = 'permitido';
  return _response || jsonb_build_object('count', _count);
end;
$function$;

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
  _season uuid := private.event_season(_event_id);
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
           private.code_hash(coalesce(rp.code, t.code)) /* el RRPP entra con su QR de temporada */,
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
           ) end,
           -- De qué tipo es, para saber sin internet si llegó tarde (ver 'late').
           case when t.kind not in ('rrpp', 'premio') then left(t.ticket_type_id::text, 8) end
         ))
  into _rows
  from public.tickets t
  left join public.profiles p on p.id = t.user_id
  left join public.rrpp_passes rp on t.kind = 'rrpp' and rp.user_id = t.user_id and rp.season_id is not distinct from _season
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
    'late', coalesce((
      select jsonb_agg(jsonb_build_array(left(tt.id::text, 8), private.late_from(_event.starts_at, tt.valid_until), tt.late_fee))
      from public.ticket_types tt where tt.event_id = _event_id and tt.valid_until is not null
    ), '[]'::jsonb),
    'tickets', coalesce(_rows, '[]'::jsonb)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION private.fill_test_event(_event_id uuid, _by uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _general uuid;
  _vip uuid;
  _free uuid;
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
  perform private.add_courtesy_types(_event_id);
  _free := private.default_ticket_type(_event_id);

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
  from public.profiles p where p.id = any(_rrpp || _tester)
  on conflict do nothing; -- ya los tienen desde que son RRPP
  insert into public.rrpp_passes (user_id, season_id) select x, null from unnest(_rrpp || _tester) x on conflict do nothing;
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
  select _event_id, private.test_name(n * 11 + n / 29), 'invitado' || n || '@prueba.invalid', 'invitacion', _free,
         _rrpp[1 + n % 8], _rrpp[1 + n % 8], now() - interval '2 hours' - ((n * 53) % 230) * interval '1 hour'
  from generate_series(1, 1000) n;
  -- Cinco anuladas, para probar ese aviso en la puerta.
  insert into public.tickets (event_id, holder_name, holder_email, kind, ticket_type_id, rrpp_id, issued_by, status, created_at)
  select _event_id, private.test_name(n * 13), 'anulado' || n || '@prueba.invalid', 'invitacion', _free, _rrpp[1], _rrpp[1], 'anulado', now() - interval '1 day'
  from generate_series(1, 5) n;

  if _season is not null then
    insert into public.points_ledger (user_id, season_id, points, reason, note, created_by)
    values (_client, _season, 500, 'ajuste', 'Puntos de prueba', _by);
  end if;
end;
$function$;

-- ---------------------------------------------------------------- Los RRPP que ya están

-- El QR que ya tenían pasa a ser el de toda la temporada: si lo guardaron o lo recibieron por mail, sigue sirviendo.
insert into public.rrpp_passes (user_id, season_id, code)
select distinct on (x.user_id, x.season) x.user_id, x.season, x.code
from (
  select t.user_id, t.code, t.created_at, e.starts_at, private.event_season(e.id) as season
  from public.tickets t
  join public.events e on e.id = t.event_id
  where t.kind = 'rrpp' and t.status <> 'anulado' and t.user_id is not null
) x
order by x.user_id, x.season, x.starts_at > now() desc, x.starts_at, x.created_at;

-- Y a todos se les habilita en las fechas que vienen. No manda mails.
select private.ensure_rrpp_pass(e.id, r.user_id)
from public.events e
cross join public.user_roles r
where e.status = 'publicado' and e.starts_at > now() - interval '12 hours' and r.role = 'rrpp';
