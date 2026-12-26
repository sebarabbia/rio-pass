-- Rio Pass · tickets como Passline, cargo por servicio, ticket amigo, control de historias
-- de los RRPP, números en vivo y fecha de prueba.
--
--  1. Cinco fechas seguidas suman 50 puntos (antes 40).
--  2. Cargo por servicio: un porcentaje por fecha (5 % de base) que se suma a cada entrada paga.
--  3. Ticket amigo: por cada entrada a precio completo, otra del mismo tipo con descuento.
--  4. La venta de un tipo de entrada se puede pausar sin perder el precio.
--  5. Control de RRPP: si subió la primera historia y la segunda.
--  6. Fecha de prueba: una fecha y unas cuentas marcadas, aisladas de lo real. No dan puntos, no
--     cobran, no mandan mails y una cuenta de prueba no puede tocar una fecha real.

-- ------------------------------------------------------------------ 1. Puntos
alter table public.points_rules alter column racha_5 set default 50;
update public.points_rules set racha_5 = 50 where racha_5 = 40;

-- ------------------------------------------------------------------ Columnas
alter table public.events
  add column service_fee_percent numeric(4, 2) not null default 5
    check (service_fee_percent >= 0 and service_fee_percent <= 30),
  add column is_test boolean not null default false;
create unique index events_una_sola_prueba on public.events (is_test) where is_test;

alter table public.ticket_types
  add column friend_percent smallint check (friend_percent is null or friend_percent between 1 and 90),
  add column sale_paused boolean not null default false;

alter table public.orders add column service_fee numeric(12, 2) not null default 0 check (service_fee >= 0);
-- Por entrada: el total de la línea es quantity * (unit_price + service_fee).
alter table public.order_items add column service_fee numeric(12, 2) not null default 0 check (service_fee >= 0);

alter table public.profiles add column is_test boolean not null default false;
create index profiles_prueba_idx on public.profiles (id) where is_test;

-- ------------------------------------------------------------------ Fecha de prueba: aislamiento
create function private.is_test_user()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select p.is_test from public.profiles p where p.id = (select auth.uid())), false)
$$;

-- Una cuenta de prueba solo puede tocar la fecha de prueba.
create function private.check_world(_event_id uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if private.is_test_user() and not exists (select 1 from public.events where id = _event_id and is_test) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
end;
$$;

-- ¿Es una cuenta de prueba?
create function private.is_test_profile(_user_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select is_test from public.profiles where id = _user_id), false)
$$;

-- ¿Se puede retirar un premio ahora? En la prueba no cuenta el horario.
create function private.pickup_open(_start time, _end time)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_test_user() or private.in_window(_start, _end)
$$;

-- La fecha de prueba nunca manda mails, tampoco a quien pruebe con su cuenta de siempre.
create function private.skip_test_mail()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if lower(new.to_email) like '%@prueba.invalid'
     or exists (select 1 from public.orders o join public.events e on e.id = o.event_id where o.id = new.order_id and e.is_test)
     or exists (select 1 from public.tickets t join public.events e on e.id = t.event_id where t.id = new.ticket_id and e.is_test) then
    return null;
  end if;
  return new;
end;
$$;
create trigger email_outbox_skip_test before insert on public.email_outbox
  for each row execute function private.skip_test_mail();

-- ------------------------------------------------------------------ Compra: cargo por servicio, ticket amigo y venta en pausa
CREATE OR REPLACE FUNCTION private.ticket_type_on_sale(_tt ticket_types, _event events)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select _event.status = 'publicado'
     and _tt.is_active
     and _tt.price > 0
     and not _tt.sale_paused
     and now() >= coalesce(_tt.sales_start_at, '-infinity'::timestamptz)
     and now() < coalesce(_tt.sales_end_at, _event.starts_at + interval '4 hours')
$function$;

drop function public.event_ticket_offer(uuid);
CREATE OR REPLACE FUNCTION public.event_ticket_offer(_event_id uuid)
 RETURNS TABLE(ticket_type_id uuid, name text, description text, price numeric, available integer, on_sale boolean, friend_percent smallint, service_fee_percent numeric, sales_start_at timestamptz)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select tt.id, tt.name, nullif(btrim(coalesce(tt.description, '')), ''), tt.price,
         case when tt.quantity is null then null
              else greatest(tt.quantity - private.ticket_type_taken(tt.id), 0) end,
         private.ticket_type_on_sale(tt, e),
         tt.friend_percent, e.service_fee_percent, tt.sales_start_at
  from public.ticket_types tt
  join public.events e on e.id = tt.event_id
  where tt.event_id = _event_id and e.status = 'publicado' and tt.is_active and tt.price > 0
    and not tt.sale_paused
  order by tt.sort_order, tt.name
$function$;
revoke execute on function public.event_ticket_offer(uuid) from public;
grant execute on function public.event_ticket_offer(uuid) to anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.create_ticket_order(_buyer uuid, _event_id uuid, _items jsonb, _redemption_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _event public.events;
  _buyer_profile public.profiles;
  _order_id uuid;
  _total numeric(12, 2) := 0;
  _count integer := 0;
  _item record;
  _tt public.ticket_types;
  _lines jsonb := '[]'::jsonb;
  _taken integer;
  _expires timestamptz := now() + interval '15 minutes';
  _superseded text[];
  _voucher public.reward_redemptions;
  _best integer := -1;
  _best_price numeric(12, 2) := 0;
  _discount numeric(12, 2) := 0;
  _line jsonb;
  _idx integer;
  _new_lines jsonb := '[]'::jsonb;
  _friend_price numeric(12, 2);
  _fee numeric(12, 2) := 0;
begin
  select * into _buyer_profile from public.profiles where id = _buyer;
  if not found then
    raise exception 'comprador_inexistente';
  end if;
  select * into _event from public.events where id = _event_id;
  if not found or _event.status <> 'publicado' then
    raise exception 'evento_no_disponible';
  end if;
  -- La fecha de prueba solo la compran las cuentas de prueba y los organizadores, y al revés.
  if _event.is_test <> _buyer_profile.is_test and not (_event.is_test and exists (
    select 1 from public.user_roles where user_id = _buyer and role = 'organizador'
  )) then
    raise exception 'evento_no_disponible';
  end if;
  if jsonb_typeof(_items) <> 'array' or jsonb_array_length(_items) = 0 then
    raise exception 'pedido_vacio';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('venta:' || _event_id::text, 0));

  if not _event.is_test and (
    select count(*) from public.orders
    where user_id = _buyer and event_id = _event_id and kind = 'entradas' and created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception 'demasiados_intentos';
  end if;

  with cancelled as (
    update public.orders
    set status = 'cancelado'
    where user_id = _buyer and event_id = _event_id and kind = 'entradas' and status = 'pendiente'
    returning mp_preference_id
  )
  select coalesce(array_agg(mp_preference_id) filter (where mp_preference_id is not null), '{}') into _superseded from cancelled;

  for _item in
    select (x->>'ticket_type_id')::uuid as ticket_type_id, sum(coalesce((x->>'quantity')::integer, 0)) as quantity,
           sum(coalesce((x->>'friend')::integer, 0)) as friend
    from jsonb_array_elements(_items) x
    group by 1
  loop
    if _item.quantity is null or _item.quantity < 1 then
      raise exception 'cantidad_invalida';
    end if;
    -- Ticket amigo: uno por cada entrada a precio completo del mismo tipo.
    if _item.friend < 0 or _item.friend > _item.quantity then
      raise exception 'amigo_sin_entrada';
    end if;
    select * into _tt from public.ticket_types where id = _item.ticket_type_id and event_id = _event_id;
    if not found or not private.ticket_type_on_sale(_tt, _event) then
      raise exception 'sector_no_disponible';
    end if;
    if _item.friend > 0 and _tt.friend_percent is null then
      raise exception 'amigo_no_disponible';
    end if;
    if _tt.quantity is not null then
      _taken := private.ticket_type_taken(_tt.id);
      if _taken + _item.quantity + _item.friend > _tt.quantity then
        raise exception 'sin_cupo';
      end if;
    end if;
    _count := _count + _item.quantity + _item.friend;
    _total := _total + _tt.price * _item.quantity;
    if _tt.price > _best_price then
      _best_price := _tt.price;
      _best := jsonb_array_length(_lines);
    end if;
    _lines := _lines || jsonb_build_object(
      'ticket_type_id', _tt.id,
      'name', _tt.name,
      'quantity', _item.quantity,
      'unit_price', _tt.price
    );
    if _item.friend > 0 then
      _friend_price := _tt.price - round(_tt.price * _tt.friend_percent / 100.0);
      _total := _total + _friend_price * _item.friend;
      _lines := _lines || jsonb_build_object(
        'ticket_type_id', _tt.id,
        'name', left(_tt.name || ' · ticket amigo', 120),
        'quantity', _item.friend,
        'unit_price', _friend_price
      );
    end if;
  end loop;

  if _count > 6 then
    raise exception 'maximo_por_compra';
  end if;

  -- Descuento RIO REWARDS: un canje de descuento por compra, sobre la entrada más cara.
  -- Va como su propia línea (cantidad 1, precio con descuento) para que Mercado Pago cobre lo mismo.
  if _redemption_id is not null then
    select * into _voucher from public.reward_redemptions where id = _redemption_id for update;
    if not found or _voucher.user_id <> _buyer or _voucher.kind <> 'descuento' or _voucher.status <> 'pendiente'
       or coalesce(_voucher.discount_percent, 0) <= 0
       or private.is_test_profile(_buyer) <> _event.is_test then
      raise exception 'descuento_no_disponible';
    end if;
    if _voucher.order_id is not null and exists (
      select 1 from public.orders o where o.id = _voucher.order_id and o.status = 'pendiente' and o.expires_at > now()
    ) then
      raise exception 'descuento_en_uso';
    end if;
    _discount := round(_best_price * _voucher.discount_percent / 100.0);
    if _best >= 0 and _discount > 0 and _discount < _best_price then
      for _line, _idx in select l, (o - 1)::integer from jsonb_array_elements(_lines) with ordinality as t(l, o) loop
        if _idx = _best then
          _new_lines := _new_lines || jsonb_build_object(
            'ticket_type_id', _line->>'ticket_type_id',
            'name', left((_line->>'name') || ' · descuento RIO REWARDS', 120),
            'quantity', 1,
            'unit_price', _best_price - _discount
          );
          if (_line->>'quantity')::integer > 1 then
            _new_lines := _new_lines || jsonb_set(_line, '{quantity}', to_jsonb((_line->>'quantity')::integer - 1));
          end if;
        else
          _new_lines := _new_lines || _line;
        end if;
      end loop;
      _lines := _new_lines;
      _total := _total - _discount;
    else
      _discount := 0;
    end if;
  end if;

  -- Cargo por servicio: por entrada, sobre lo que se paga por ella, redondeado a pesos.
  select coalesce(jsonb_agg(l || jsonb_build_object('service_fee', round((l->>'unit_price')::numeric * _event.service_fee_percent / 100.0)) order by o), '[]'::jsonb),
         coalesce(sum(round((l->>'unit_price')::numeric * _event.service_fee_percent / 100.0) * (l->>'quantity')::integer), 0)
  into _lines, _fee
  from jsonb_array_elements(_lines) with ordinality as t(l, o);
  _total := _total + _fee;

  insert into public.orders (user_id, event_id, kind, status, total, currency, expires_at, discount, redemption_id, service_fee)
  values (_buyer, _event_id, 'entradas', 'pendiente', _total, 'ARS', _expires, _discount,
          case when _discount > 0 then _voucher.id end, _fee)
  returning id into _order_id;

  insert into public.order_items (order_id, ticket_type_id, name, quantity, unit_price, service_fee)
  select _order_id, (l->>'ticket_type_id')::uuid, l->>'name', (l->>'quantity')::integer, (l->>'unit_price')::numeric, (l->>'service_fee')::numeric
  from jsonb_array_elements(_lines) l;

  if _voucher.id is not null and _discount > 0 then
    update public.reward_redemptions set order_id = _order_id where id = _voucher.id;
  end if;

  return jsonb_build_object(
    'order_id', _order_id,
    'total', _total,
    'discount', _discount,
    'service_fee', _fee,
    'is_test', _event.is_test,
    'expires_at', _expires,
    'event_name', _event.name,
    'event_slug', _event.slug,
    'buyer_email', _buyer_profile.email,
    'buyer_name', _buyer_profile.full_name,
    'items', _lines,
    'superseded_preferences', to_jsonb(_superseded)
  );
end;
$function$;

drop function public.event_sales_summary(uuid);
CREATE OR REPLACE FUNCTION public.event_sales_summary(_event_id uuid)
 RETURNS TABLE(ticket_type_id uuid, name text, price numeric, quantity integer, sold integer, reserved integer, revenue numeric, on_sale boolean, friends integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return query
    select tt.id, tt.name, tt.price, tt.quantity,
           (select count(*) from public.tickets t where t.ticket_type_id = tt.id and t.order_id is not null and t.status <> 'anulado')::integer,
           (select coalesce(sum(i.quantity), 0) from public.order_items i join public.orders o on o.id = i.order_id
             where i.ticket_type_id = tt.id and o.status = 'pendiente' and o.expires_at > now())::integer,
           (select coalesce(sum(i.quantity * i.unit_price), 0) from public.order_items i join public.orders o on o.id = i.order_id
             where i.ticket_type_id = tt.id and o.status = 'pagado'),
           private.ticket_type_on_sale(tt, e),
           (select coalesce(sum(i.quantity), 0) from public.order_items i join public.orders o on o.id = i.order_id
             where i.ticket_type_id = tt.id and o.status = 'pagado' and i.name like '% · ticket amigo')::integer
    from public.ticket_types tt
    join public.events e on e.id = tt.event_id
    where tt.event_id = _event_id and tt.is_active
    order by tt.sort_order, tt.name;
end;
$function$;
revoke execute on function public.event_sales_summary(uuid) from public, anon;
grant execute on function public.event_sales_summary(uuid) to authenticated, service_role;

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
        'nfc', count(*) filter (where result = 'permitido' and method = 'nfc')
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

-- ------------------------------------------------------------------ Aislamiento de la fecha de prueba
CREATE OR REPLACE FUNCTION private.events_before_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  -- Solo la crea create_test_event; después no cambia.
  if tg_op = 'INSERT' and current_user in ('anon', 'authenticated') then
    new.is_test := false;
  elsif tg_op = 'UPDATE' then
    new.is_test := old.is_test;
  end if;
  if new.status = 'publicado' and (tg_op = 'INSERT' or old.status is distinct from 'publicado') then
    new.published_at := now();
  end if;
  if tg_op = 'UPDATE' then
    new.updated_at := now();
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION private.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into public.profiles (id, full_name, phone, email, is_test)
  values (
    new.id,
    left(coalesce(trim(new.raw_user_meta_data ->> 'full_name'), ''), 80),
    nullif(left(coalesce(trim(new.raw_user_meta_data ->> 'phone'), new.phone, ''), 30), ''),
    new.email,
    coalesce(lower(new.email) like '%@prueba.invalid', false)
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

CREATE OR REPLACE FUNCTION private.event_season(_event_id uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- Sin temporada: así la fecha de prueba no da puntos ni corta rachas.
  select case when not e.is_test then coalesce(
    e.season_id,
    (select s.id from public.seasons s
      where (e.starts_at at time zone 'America/Argentina/Buenos_Aires')::date between s.starts_on and s.ends_on
      order by s.starts_on desc
      limit 1),
    (select s.id from public.seasons s where s.is_current limit 1)
  ) end
  from public.events e
  where e.id = _event_id
$function$;

CREATE OR REPLACE FUNCTION private.live_event_id()
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select e.id from public.events e
  where e.status = 'publicado' and e.is_test = private.is_test_user()
    and now() >= e.starts_at - interval '1 hour'
    and now() < coalesce(e.ends_at, e.starts_at + interval '10 hours') + interval '1 hour'
  order by e.starts_at desc
  limit 1
$function$;

CREATE OR REPLACE FUNCTION private.rewards_standings(_season_id uuid)
 RETURNS TABLE(user_id uuid, points bigint, attendances bigint, pos bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with staff as materialized (
    select distinct r.user_id from public.user_roles r where r.role in ('organizador', 'acreditador', 'barra')
  ),
  season_events as materialized (
    select e.id from public.events e where private.event_season(e.id) = _season_id
  ),
  attended as materialized (
    select a.user_id, count(*) as total
    from public.attendances a
    where a.event_id in (select id from season_events)
    group by a.user_id
  ),
  totals as materialized (
    select l.user_id, sum(l.points) as points, max(l.created_at) as reached_at
    from public.points_ledger l
    where l.season_id = _season_id and l.reason not in ('canje', 'canje_devolucion')
    group by l.user_id
    having sum(l.points) > 0
  )
  select t.user_id, t.points, coalesce(a.total, 0),
         row_number() over (order by t.points desc, t.reached_at, t.user_id)
  from totals t
  left join attended a on a.user_id = t.user_id
  where not exists (select 1 from staff s where s.user_id = t.user_id)
    and not exists (select 1 from public.profiles p where p.id = t.user_id and p.is_test)
$function$;

CREATE OR REPLACE FUNCTION public.reward_entry_events()
 RETURNS TABLE(event_id uuid, slug text, name text, starts_at timestamp with time zone, free_left integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select e.id, e.slug, e.name, e.starts_at, private.free_qr_left(e.id)
  from public.events e
  where e.status = 'publicado' and not e.is_locked and e.is_test = private.is_test_user()
    and now() < e.starts_at + interval '3 hours'
    and coalesce(private.free_qr_left(e.id), 1) > 0
  order by e.starts_at
$function$;

CREATE OR REPLACE FUNCTION public.rewards_catalog()
 RETURNS TABLE(id uuid, name text, description text, photo_path text, points integer, kind reward_kind, window_start time without time zone, window_end time without time zone, discount_percent smallint, stock integer, available boolean, unavailable_reason text, caja_options text[])
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _live boolean := private.live_event_id() is not null;
  _entry boolean := exists (select 1 from public.reward_entry_events());
  _options text[];
begin
  select coalesce(array_agg(w.name order by w.sort_order, w.points), '{}') into _options
  from public.rewards w
  where w.is_active and w.kind <> 'caja' and w.caja_weight > 0 and (w.stock is null or w.stock > 0);

  return query
    select w.id, w.name, w.description, w.photo_path, w.points, w.kind,
           w.window_start, w.window_end, w.discount_percent, w.stock,
           x.reason is null,
           x.reason,
           case when w.kind = 'caja' then _options end
    from public.rewards w
    cross join lateral (
      select case
        when w.stock is not null and w.stock <= 0 then 'sin_stock'
        when w.kind = 'retiro' and not (_live and private.pickup_open(w.window_start, w.window_end)) then 'fuera_de_horario'
        when w.kind = 'entrada' and not _entry then 'sin_fechas'
        when w.kind = 'caja' and cardinality(_options) = 0 then 'sin_stock'
      end as reason
    ) x
    where w.is_active
    order by w.sort_order, w.points, w.name;
end;
$function$;

CREATE OR REPLACE FUNCTION public.redeem_reward(_reward_id uuid, _event_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _uid uuid := auth.uid();
  _reward public.rewards;
  _season uuid := private.current_season();
  _r public.reward_redemptions;
  _child public.reward_redemptions;
  _ticket public.tickets;
begin
  if _uid is null then
    raise exception 'sin_sesion' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('puntos:' || _uid::text, 0));

  select * into _reward from public.rewards where id = _reward_id and is_active for update;
  if not found then
    raise exception 'premio_no_disponible';
  end if;
  if _reward.stock is not null and _reward.stock <= 0 then
    raise exception 'sin_stock';
  end if;
  if _season is null then
    raise exception 'sin_temporada';
  end if;
  if private.points_balance(_uid) < _reward.points then
    raise exception 'puntos_insuficientes';
  end if;
  if _reward.kind = 'retiro'
     and (private.live_event_id() is null or not private.pickup_open(_reward.window_start, _reward.window_end)) then
    raise exception 'fuera_de_horario';
  end if;
  if _reward.kind = 'entrada' and _event_id is null then
    raise exception 'elegi_fecha';
  end if;

  insert into public.reward_redemptions (user_id, reward_id, kind, name, points, discount_percent, event_id)
  values (_uid, _reward.id, _reward.kind, _reward.name, _reward.points, _reward.discount_percent,
          case when _reward.kind = 'retiro' then private.live_event_id() end)
  returning * into _r;

  insert into public.points_ledger (user_id, season_id, points, reason, redemption_id, note, created_by)
  values (_uid, _season, -_reward.points, 'canje', _r.id, left(_reward.name, 200), null);

  if _reward.stock is not null and not private.is_test_user() then
    update public.rewards set stock = stock - 1 where id = _reward.id;
  end if;

  if _reward.kind = 'entrada' then
    _ticket := private.issue_reward_ticket(_r.id, _event_id);
  elsif _reward.kind = 'caja' then
    _child := private.open_box(_r.id);
  end if;

  return jsonb_build_object(
    'id', _r.id,
    'kind', _r.kind,
    'name', _r.name,
    'code', _r.code,
    'ticket_code', _ticket.code,
    'prize', case when _child.id is not null then jsonb_build_object(
      'id', _child.id, 'kind', _child.kind, 'name', _child.name, 'code', _child.code
    ) end,
    'balance', private.points_balance(_uid)
  );
end;
$function$;

-- Los premios de la prueba no mueven el stock de verdad.
CREATE OR REPLACE FUNCTION private.open_box(_parent_id uuid)
 RETURNS reward_redemptions
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _parent public.reward_redemptions;
  _total integer;
  _pick numeric;
  _acc integer := 0;
  _opt public.rewards;
  _won public.rewards;
  _child public.reward_redemptions;
begin
  select * into _parent from public.reward_redemptions where id = _parent_id for update;
  select coalesce(sum(w.caja_weight), 0) into _total
  from public.rewards w
  where w.is_active and w.kind <> 'caja' and w.caja_weight > 0 and (w.stock is null or w.stock > 0);
  if _total <= 0 then
    raise exception 'caja_vacia';
  end if;

  _pick := random() * _total;
  for _opt in
    select * from public.rewards w
    where w.is_active and w.kind <> 'caja' and w.caja_weight > 0 and (w.stock is null or w.stock > 0)
    order by w.sort_order, w.id
    for update
  loop
    _acc := _acc + _opt.caja_weight;
    if _pick < _acc then
      _won := _opt;
      exit;
    end if;
  end loop;
  if _won.id is null then
    _won := _opt;
  end if;

  if _won.stock is not null and not private.is_test_profile(_parent.user_id) then
    update public.rewards set stock = stock - 1 where id = _won.id;
  end if;

  insert into public.reward_redemptions (user_id, reward_id, kind, name, points, discount_percent, parent_id)
  values (_parent.user_id, _won.id, _won.kind, _won.name, 0, _won.discount_percent, _parent.id)
  returning * into _child;

  update public.reward_redemptions set status = 'usado', used_at = now() where id = _parent.id;
  return _child;
end;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_redemption(_redemption_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _r public.reward_redemptions;
  _child public.reward_redemptions;
  _ticket public.tickets;
  _season uuid := private.current_season();
begin
  if not private.has_role('organizador'::public.app_role) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select * into _r from public.reward_redemptions where id = _redemption_id for update;
  if not found then
    raise exception 'canje_inexistente';
  end if;
  if _r.status = 'cancelado' then
    raise exception 'ya_cancelado';
  end if;
  if _r.status = 'entregado' then
    raise exception 'ya_entregado';
  end if;
  if _r.kind = 'descuento' and _r.status = 'usado' then
    raise exception 'descuento_usado';
  end if;
  -- Reservado en una compra sin terminar: si se paga, el descuento ya está aplicado en ese precio.
  if _r.kind = 'descuento' and _r.order_id is not null and exists (
    select 1 from public.orders o where o.id = _r.order_id and o.status = 'pendiente' and o.expires_at > now()
  ) then
    raise exception 'descuento_en_uso';
  end if;
  if _r.kind = 'entrada' and _r.ticket_id is not null then
    select * into _ticket from public.tickets where id = _r.ticket_id for update;
    if found and _ticket.status = 'usado' then
      raise exception 'entrada_usada';
    end if;
  end if;
  if _r.kind = 'caja' then
    select * into _child from public.reward_redemptions where parent_id = _r.id for update;
    if _child.id is not null and _child.status <> 'pendiente' then
      raise exception 'caja_ya_usada';
    end if;
    if _child.order_id is not null and exists (
      select 1 from public.orders o where o.id = _child.order_id and o.status = 'pendiente' and o.expires_at > now()
    ) then
      raise exception 'descuento_en_uso';
    end if;
  end if;

  update public.reward_redemptions
  set status = 'cancelado', cancelled_at = now(), cancelled_by = auth.uid()
  where id = _r.id;

  if _ticket.id is not null and _ticket.status = 'valido' then
    update public.tickets set status = 'anulado' where id = _ticket.id;
  end if;
  if _child.id is not null then
    update public.reward_redemptions
    set status = 'cancelado', cancelled_at = now(), cancelled_by = auth.uid()
    where id = _child.id;
    update public.rewards set stock = stock + 1 where id = _child.reward_id and stock is not null and not private.is_test_profile(_r.user_id);
  end if;
  if _r.reward_id is not null then
    update public.rewards set stock = stock + 1 where id = _r.reward_id and stock is not null and not private.is_test_profile(_r.user_id);
  end if;
  if _r.points > 0 then
    if _season is null then
      raise exception 'sin_temporada';
    end if;
    insert into public.points_ledger (user_id, season_id, points, reason, redemption_id, note, created_by)
    values (_r.user_id, _season, _r.points, 'canje_devolucion', _r.id, left('Devolución: ' || _r.name, 200), null)
    on conflict (redemption_id) where reason = 'canje_devolucion' do nothing;
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION private.ticket_voided_points()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _r public.reward_redemptions;
  _season uuid;
begin
  begin
    insert into public.points_ledger (user_id, season_id, points, reason, event_id, order_id, ticket_id, note, created_by)
    select l.user_id, l.season_id, -l.points, 'devolucion', l.event_id, l.order_id, l.ticket_id, 'Entrada anulada', null
    from public.points_ledger l
    where l.ticket_id = new.id and l.reason = 'compra'
    on conflict (ticket_id) where reason = 'devolucion' do nothing;

    if new.kind = 'premio' then
      -- La que salió de una caja sorpresa no costó puntos: vuelve a quedar para elegir otra fecha.
      update public.reward_redemptions
      set status = 'pendiente', used_at = null, ticket_id = null, event_id = null
      where ticket_id = new.id and status = 'usado' and parent_id is not null;

      update public.reward_redemptions
      set status = 'cancelado', cancelled_at = now(), cancelled_by = auth.uid()
      where ticket_id = new.id and status = 'usado'
      returning * into _r;
      if _r.id is not null then
        _season := private.current_season();
        if _r.points > 0 and _season is not null then
          insert into public.points_ledger (user_id, season_id, points, reason, redemption_id, note, created_by)
          values (_r.user_id, _season, _r.points, 'canje_devolucion', _r.id, left('Devolución: ' || _r.name, 200), null)
          on conflict (redemption_id) where reason = 'canje_devolucion' do nothing;
        end if;
        update public.rewards set stock = stock + 1 where id = _r.reward_id and stock is not null and not private.is_test_profile(_r.user_id);
      end if;
    end if;
  exception when others then
    raise warning 'ticket_voided_points (%): %', new.id, sqlerrm;
  end;
  return new;
end;
$function$;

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

  select tt.id into _tt from public.ticket_types tt
  where tt.event_id = _event_id and tt.is_active
  order by tt.sort_order, tt.name
  limit 1;

  insert into public.tickets (event_id, user_id, holder_name, holder_email, kind, ticket_type_id, issued_by)
  values (_event_id, _r.user_id, nullif(_profile.full_name, ''), _profile.email, 'premio', _tt, _r.user_id)
  returning * into _ticket;

  update public.reward_redemptions
  set status = 'usado', used_at = now(), event_id = _event_id, ticket_id = _ticket.id
  where id = _r.id;
  return _ticket;
end;
$function$;

CREATE OR REPLACE FUNCTION public.deliver_reward(_event_id uuid, _value text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _uid uuid := auth.uid();
  _raw text := left(trim(coalesce(_value, '')), 300);
  _code text;
  _r public.reward_redemptions;
  _start time;
  _end time;
  _result text := 'rechazado';
  _reason text;
  _holder text;
  _previous_at timestamptz;
  _previous_by text;
  _count integer;
begin
  if _uid is null or not (private.has_role('acreditador') or private.has_role('organizador')) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform private.check_world(_event_id);
  if not exists (select 1 from public.events where id = _event_id) then
    raise exception 'evento_inexistente';
  end if;

  _code := regexp_replace(regexp_replace(_raw, '^.*/canje/', ''), '[?#/].*$', '');
  select * into _r from public.reward_redemptions where code = _code for update;

  if not found then
    _reason := 'canje_no_registrado';
  else
    select nullif(p.full_name, '') into _holder from public.profiles p where p.id = _r.user_id;
    select w.window_start, w.window_end into _start, _end from public.rewards w where w.id = _r.reward_id;
    if _r.status = 'cancelado' then
      _reason := 'canje_anulado';
    elsif _r.status = 'entregado' then
      _reason := 'canje_ya_entregado';
      _previous_at := _r.delivered_at;
      select private.short_name(p.full_name) into _previous_by from public.profiles p where p.id = _r.delivered_by;
    elsif _r.kind <> 'retiro' or _r.status <> 'pendiente' then
      _reason := 'canje_no_se_retira';
    elsif (select e.is_test from public.events e where e.id = _event_id)
          is distinct from (select p.is_test from public.profiles p where p.id = _r.user_id) then
      _reason := 'canje_no_es_esta_noche';
    elsif not private.event_live(_event_id) then
      _reason := 'canje_no_es_esta_noche';
    elsif not private.in_window(_start, _end)
          and not (select e.is_test from public.events e where e.id = _event_id) then
      _reason := 'canje_fuera_de_horario';
    else
      update public.reward_redemptions
      set status = 'entregado', delivered_at = now(), delivered_by = _uid, event_id = _event_id
      where id = _r.id;
      _result := 'permitido';
    end if;
  end if;

  select count(*) into _count from public.access_scans where event_id = _event_id and result = 'permitido';

  return jsonb_build_object(
    'result', _result,
    'reason', _reason,
    'kind', 'canje',
    'holder', _holder,
    'prize', _r.name,
    'window', case when _start is not null then to_char(_start, 'HH24:MI') || ' a ' || to_char(_end, 'HH24:MI') end,
    'previous_at', _previous_at,
    'previous_by', _previous_by,
    'count', _count,
    'points', null,
    'rrpp', false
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
    or (_person is not null and exists (select 1 from public.user_roles where user_id = _person and role = 'rrpp'));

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
           t.kind = 'rrpp' or exists (select 1 from public.user_roles r where r.user_id = t.user_id and r.role = 'rrpp'),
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

CREATE OR REPLACE FUNCTION public.door_stats(_event_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not (private.has_role('acreditador') or private.has_role('organizador')) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform private.check_world(_event_id);
  return (
    select jsonb_build_object(
      'permitidos', count(*) filter (where result = 'permitido'),
      'rechazados', count(*) filter (where result = 'rechazado'),
      'qr', count(*) filter (where result = 'permitido' and method in ('qr', 'manual')),
      'nfc', count(*) filter (where result = 'permitido' and method = 'nfc')
    )
    from public.access_scans
    where event_id = _event_id
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.door_search(_event_id uuid, _query text)
 RETURNS TABLE(id uuid, holder text, sector text, status ticket_status, kind ticket_kind, used_at timestamp with time zone, issuer text, order_position integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _raw text := btrim(coalesce(_query, ''));
  _words text[];
begin
  if not (private.has_role('acreditador') or private.has_role('organizador')) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform private.check_world(_event_id);
  if char_length(_raw) < 2 then
    return;
  end if;
  -- Cada palabra, en cualquier orden ("pérez martín" encuentra a "Martín Pérez"), con los comodines de LIKE escapados.
  select array_agg('%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%') into _words
  from unnest(regexp_split_to_array(private.fold(_raw), '\s+')) w where w <> '';
  return query
    select t.id, coalesce(t.holder_name, p.full_name), tt.name, t.status, t.kind, t.used_at,
           case when i.id is null then null else private.short_name(i.full_name) end, t.order_position::integer
    from public.tickets t
    left join public.profiles p on p.id = t.user_id
    left join public.ticket_types tt on tt.id = t.ticket_type_id
    left join public.profiles i on i.id = t.issued_by
    left join public.orders o on o.id = t.order_id
    left join public.profiles b on b.id = o.user_id
    where t.event_id = _event_id
      and (
        private.fold(coalesce(t.holder_name, p.full_name)) like all (_words)
        or (position('@' in _raw) > 0 and (lower(coalesce(t.holder_email, p.email)) = lower(_raw) or lower(b.email) = lower(_raw)))
        or o.number = upper(_raw)
      )
    order by (t.status = 'valido') desc, coalesce(t.holder_name, p.full_name), t.order_position
    limit 31;
end;
$function$;

CREATE OR REPLACE FUNCTION public.door_undo(_client_id uuid, _device uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _uid uuid := auth.uid();
  _scan public.access_scans;
  _ticket public.tickets;
  _other public.access_scans;
  _left public.ticket_status := 'valido';
  _person uuid;
  _count integer;
begin
  if _uid is null or not (private.has_role('acreditador') or private.has_role('organizador')) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  -- Mismo orden que al validar y al devolver una compra: la lectura (por si todavía se está
  -- guardando), la compra, la entrada y la persona. Así no se traban entre sí.
  perform pg_advisory_xact_lock(hashtextextended('lectura:' || _client_id::text, 0));
  select * into _scan from public.access_scans where client_id = _client_id;
  if not found or _scan.ticket_id is null then
    raise exception 'lectura_inexistente';
  end if;
  perform private.check_world(_scan.event_id);
  perform 1 from public.orders where id = (select order_id from public.tickets where id = _scan.ticket_id) for share;
  select * into _ticket from public.tickets where id = _scan.ticket_id for update;
  select * into _scan from public.access_scans where client_id = _client_id;
  if _scan.reason = 'deshecho' then
    return jsonb_build_object('undone', true, 'ticket', _ticket.status);
  end if;
  if _scan.result <> 'permitido' or _scan.reason is not null or _ticket.status <> 'usado' then
    raise exception 'no_se_puede_deshacer';
  end if;
  if not private.has_role('organizador') then
    if _device is null or _scan.device is distinct from _device or _scan.scanned_by is distinct from _uid
       or _scan.created_at <= now() - interval '10 minutes' then
      raise exception 'fuera_de_plazo';
    end if;
    -- Leer y deshacer una y otra vez el mismo QR haría pasar gente sin que se note.
    if exists (select 1 from public.access_scans s where s.ticket_id = _ticket.id and s.reason = 'deshecho') then
      raise exception 'ya_se_deshizo';
    end if;
  end if;

  update public.access_scans
  set result = 'rechazado', reason = 'deshecho', response = jsonb_build_object('result', 'rechazado', 'reason', 'deshecho'),
      undone_by = _uid, undone_at = now()
  where id = _scan.id;

  -- ¿Alguien más entró con este mismo QR por un celular sin conexión? Entonces el ingreso es suyo:
  -- la entrada sigue usada, y deja de figurar como repetida.
  select * into _other from public.access_scans s
  where s.ticket_id = _ticket.id and s.result = 'permitido' and s.reason = 'duplicado'
  order by s.created_at limit 1;
  if found then
    _left := 'usado';
    update public.tickets set used_at = _other.created_at, used_by = _other.scanned_by where id = _ticket.id;
    update public.access_scans set reason = null, response = response || jsonb_build_object('reason', null, 'previous_at', null) where id = _other.id;
  else
    -- Si mientras tanto se devolvió la plata, la entrada no puede volver a valer.
    if exists (select 1 from public.orders o where o.id = _ticket.order_id and o.status = 'reembolsado') then
      _left := 'anulado';
    end if;
    update public.tickets set status = _left, used_at = null, used_by = null where id = _ticket.id;
    delete from public.points_ledger where ticket_id = _ticket.id and reason in ('invitado_rrpp', 'qr_extra');
  end if;

  -- La asistencia y sus puntos quedan solo si la persona entró con otro QR. Si vuelve a pasar, se dan de nuevo.
  -- (entró sin cuenta y la creó después: la lectura no dice de quién es, la entrada sí)
  _person := coalesce(_scan.user_id, _ticket.user_id);
  if _person is not null then
    perform pg_advisory_xact_lock(hashtextextended('persona:' || _scan.event_id::text || ':' || _person::text, 0));
    select s.* into _other from public.access_scans s
    left join public.tickets t on t.id = s.ticket_id
    where s.event_id = _scan.event_id and coalesce(s.user_id, t.user_id) = _person and s.result = 'permitido' and s.reason is null
    order by s.id limit 1;
    if found then
      update public.attendances set first_scan_id = _other.id
      where event_id = _scan.event_id and user_id = _person and first_scan_id = _scan.id;
      if found then
        -- Ese otro QR pasa a ser su entrada de la noche: ya no es uno extra.
        delete from public.points_ledger where ticket_id = _other.ticket_id and reason = 'qr_extra';
      end if;
    else
      delete from public.attendances where event_id = _scan.event_id and user_id = _person;
      delete from public.points_ledger
      where event_id = _scan.event_id and user_id = _person and reason in ('asistencia', 'racha', 'asistencia_perfecta');
    end if;
  end if;

  select count(*) into _count from public.access_scans where event_id = _scan.event_id and result = 'permitido';
  return jsonb_build_object('undone', true, 'ticket', _left, 'count', _count);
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
    where e.status = 'publicado' and e.is_test = private.is_test_user() and e.starts_at >= now() - interval '12 hours'
    order by e.starts_at;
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

  delete from public.user_roles where user_id = _user_id and role <> 'cliente';
  insert into public.user_roles (user_id, role) values (_user_id, 'cliente') on conflict do nothing;
  if _profile <> 'cliente' then
    insert into public.user_roles (user_id, role) values (_user_id, _profile);
  end if;

  -- Un RRPP nuevo queda a cargo de quien lo dio de alta; los demás perfiles no tienen responsable.
  update public.profiles
  set manager_id = case when _profile = 'rrpp' then coalesce(manager_id, auth.uid()) else null end
  where id = _user_id;
end;
$function$;

-- ------------------------------------------------------------------ RRPP: control de historias
create table public.rrpp_story_checks (
  event_id  uuid not null references public.events (id) on delete cascade,
  rrpp_id   uuid not null references public.profiles (id) on delete cascade,
  story     smallint not null check (story in (1, 2)),
  marked_by uuid references public.profiles (id) on delete set null default auth.uid(),
  marked_at timestamptz not null default now(),
  primary key (event_id, rrpp_id, story)
);
create index rrpp_story_checks_rrpp_idx on public.rrpp_story_checks (rrpp_id);
create index rrpp_story_checks_marked_by_idx on public.rrpp_story_checks (marked_by);
alter table public.rrpp_story_checks enable row level security;
revoke all on public.rrpp_story_checks from anon, authenticated;
grant select on public.rrpp_story_checks to authenticated;
create policy "rrpp_story_checks: organizador lee" on public.rrpp_story_checks
  for select to authenticated using ((select private.has_role('organizador')));

-- Marca o desmarca una historia de un RRPP en una fecha.
create function public.set_story_check(_event_id uuid, _rrpp_id uuid, _story integer, _done boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if _story not in (1, 2) or _done is null then
    raise exception 'historia_invalida';
  end if;
  if _done then
    insert into public.rrpp_story_checks (event_id, rrpp_id, story, marked_by)
    values (_event_id, _rrpp_id, _story, auth.uid())
    on conflict do nothing;
  else
    delete from public.rrpp_story_checks where event_id = _event_id and rrpp_id = _rrpp_id and story = _story;
  end if;
end;
$$;
revoke execute on function public.set_story_check(uuid, uuid, integer, boolean) from public, anon;
grant execute on function public.set_story_check(uuid, uuid, integer, boolean) to authenticated, service_role;

drop function public.event_rrpp_board(uuid);
CREATE OR REPLACE FUNCTION public.event_rrpp_board(_event_id uuid)
 RETURNS TABLE(rrpp_id uuid, full_name text, email text, phone text, manager_id uuid, manager_name text, enabled boolean, extra integer, issued integer, used integer, story_1 boolean, story_2 boolean)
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
           exists (select 1 from public.rrpp_story_checks s where s.event_id = _event_id and s.rrpp_id = p.id and s.story = 2)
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
    where p.is_test = e.is_test
    order by lower(p.full_name);
end;
$function$;
revoke execute on function public.event_rrpp_board(uuid) from public, anon;
grant execute on function public.event_rrpp_board(uuid) to authenticated, service_role;
-- ------------------------------------------------------------------ Números en vivo
-- Lo que mira el organizador durante la noche. Liviana: la pide el panel cada pocos segundos.
create function public.event_live_numbers(_event_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
      select sc.id, sc.created_at, sc.result, sc.method, sc.ticket_id, sc.user_id
      from public.access_scans sc where sc.event_id = _event_id
    )
    select jsonb_build_object(
      'now', clock_timestamp(),
      'live', private.event_live(_event_id),
      'inside', (select count(*) from s where result = 'permitido'),
      'last_10', (select count(*) from s where result = 'permitido' and created_at > now() - interval '10 minutes'),
      'rejected', (select count(*) from s where result = 'rechazado'),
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
$$;
revoke execute on function public.event_live_numbers(uuid) from public, anon;
grant execute on function public.event_live_numbers(uuid) to authenticated, service_role;

-- ------------------------------------------------------------------ Fecha de prueba
-- Cuenta inventada (sin contraseña): si ya existe, la devuelve. handle_new_user crea el perfil.
create function private.test_account(_email text, _name text, _role public.app_role, _manager uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  _id uuid;
begin
  if _email not like '%@prueba.invalid' then
    raise exception 'no_es_prueba';
  end if;
  select id into _id from public.profiles where email = _email and is_test;
  if _id is null then
    _id := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change_token_new, email_change)
    values ('00000000-0000-0000-0000-000000000000', _id, 'authenticated', 'authenticated', _email, '', now(),
            '{"provider":"email","providers":["email"]}', jsonb_build_object('full_name', _name), now(), now(), '', '', '', '');
  else
    update auth.users set encrypted_password = '' where id = _id and encrypted_password <> '';
  end if;
  if _role <> 'cliente' then
    insert into public.user_roles (user_id, role) values (_id, _role) on conflict do nothing;
  end if;
  if _role = 'rrpp' then
    update public.profiles set manager_id = _manager where id = _id;
  end if;
  return _id;
end;
$$;

create function private.test_name(_n integer)
returns text language sql immutable set search_path = '' as $$
  select (array['Sofía','Martín','Valentina','Tomás','Camila','Joaquín','Lucía','Franco','Agustina','Nicolás','Milagros','Bruno',
                'Julieta','Facundo','Martina','Ignacio','Rocío','Ezequiel','Abril','Santino','Delfina','Gonzalo','Pilar','Ramiro',
                'Candela','Leandro','Florencia','Mateo','Guadalupe'])[1 + _n % 29]
      || ' ' ||
         (array['Gómez','Fernández','Rodríguez','López','Benítez','Sosa','Acosta','Romero','Medina','Herrera','Aguirre','Giménez',
                'Molina','Silva','Castro','Rojas','Ortiz','Núñez','Luna','Juárez','Cabrera','Ríos','Ferreyra','Godoy',
                'Morales','Domínguez','Vera','Peralta','Ojeda','Cardozo','Ledesma'])[1 + (_n * 7) % 31]
$$;

-- Borra lo que pasó en la fecha de prueba (no la fecha ni las cuentas).
create function private.wipe_test_event(_event_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.events where id = _event_id and is_test) then
    raise exception 'no_es_prueba';
  end if;
  delete from public.reward_redemptions where user_id in (select id from public.profiles where is_test);
  delete from public.points_ledger where user_id in (select id from public.profiles where is_test);
  delete from public.payments where order_id in (select id from public.orders where event_id = _event_id);
  delete from public.access_scans where event_id = _event_id;
  delete from public.attendances where event_id = _event_id;
  delete from public.tickets where event_id = _event_id;
  delete from public.orders where event_id = _event_id;
  delete from public.rrpp_event_access where event_id = _event_id;
  delete from public.rrpp_story_checks where event_id = _event_id;
  delete from public.door_devices where event_id = _event_id;
end;
$$;

-- 200 anticipadas en 130 compras y 1.000 QR sin cargo entregados por 8 RRPP, todo inventado.
create function private.fill_test_event(_event_id uuid, _by uuid)
returns void language plpgsql security definer set search_path = '' as $$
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
  select _event_id, x, true, 0, case when x = _tester then 30 else 150 end, _by from unnest(_rrpp || _tester) x;
  insert into public.tickets (event_id, user_id, holder_name, holder_email, kind, rrpp_id, issued_by, created_at)
  select _event_id, p.id, p.full_name, p.email, 'rrpp', p.id, _by, now() - interval '12 days'
  from public.profiles p where p.id = any(_rrpp || _tester);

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
$$;

-- Crea la fecha de prueba (una sola a la vez), como si fuese hoy.
create function public.create_test_event()
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  _id uuid;
begin
  if not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fecha_de_prueba', 0));
  select id into _id from public.events where is_test;
  if _id is not null then
    return _id;
  end if;
  insert into public.events (slug, name, description, starts_at, ends_at, status, capacity, rrpp_total_cap, created_by, is_test)
  values ('preapertura-prueba', 'Preapertura', 'Fecha de prueba: nada de esto es real.',
          date_trunc('hour', now()), date_trunc('hour', now()) + interval '9 hours', 'publicado', 1500, 1200, auth.uid(), true)
  returning id into _id;
  insert into public.ticket_types (event_id, name, description, price, quantity, sort_order, friend_percent)
  values (_id, 'General', null, 15000, 400, 1, 50),
         (_id, 'VIP +25', 'Para mayores de 25', 25000, 80, 2, null);
  perform private.fill_test_event(_id, auth.uid());
  return _id;
end;
$$;

-- Vuelve la prueba al principio: nadie entró, y la fecha arranca ahora.
create function public.reset_test_event(_event_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fecha_de_prueba', 0));
  perform private.wipe_test_event(_event_id);
  update public.events
  set starts_at = date_trunc('hour', now()), ends_at = date_trunc('hour', now()) + interval '9 hours', status = 'publicado'
  where id = _event_id;
  delete from public.ticket_types where event_id = _event_id;
  insert into public.ticket_types (event_id, name, description, price, quantity, sort_order, friend_percent)
  values (_event_id, 'General', null, 15000, 400, 1, 50),
         (_event_id, 'VIP +25', 'Para mayores de 25', 25000, 80, 2, null);
  perform private.fill_test_event(_event_id, auth.uid());
end;
$$;

-- Borra la fecha de prueba y todas sus cuentas inventadas.
create function public.delete_test_event(_event_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fecha_de_prueba', 0));
  perform private.wipe_test_event(_event_id);
  delete from public.events where id = _event_id and is_test;
  delete from auth.users u using public.profiles p
  where p.id = u.id and p.is_test and lower(u.email) like '%@prueba.invalid';
end;
$$;

-- Hace entrar a varias personas inventadas, como si las leyera otro celular de la puerta.
create function public.test_door_burst(_event_id uuid, _count integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  _door uuid;
  _n integer;
begin
  if not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if not exists (select 1 from public.events where id = _event_id and is_test) then
    raise exception 'no_es_prueba';
  end if;
  if _count is null or _count not between 1 and 200 then
    raise exception 'cantidad_invalida';
  end if;
  select id into _door from public.profiles where email = 'puerta@prueba.invalid' and is_test;
  with chosen as (
    select t.id from public.tickets t
    where t.event_id = _event_id and t.status = 'valido' and t.kind <> 'rrpp'
      and (t.holder_email like 'invitado%@prueba.invalid' or t.holder_email like 'comprador%@prueba.invalid')
    order by random() limit _count
    for update skip locked
  ),
  used as (
    update public.tickets t set status = 'usado', used_at = now(), used_by = _door
    from chosen c where t.id = c.id
    returning t.id, t.user_id
  )
  insert into public.access_scans (event_id, method, result, ticket_id, user_id, raw_value, scanned_by, client_id, device, created_at)
  select _event_id, 'qr', 'permitido', u.id, u.user_id, 'simulado', _door, gen_random_uuid(), '00000000-0000-4000-8000-000000000001', now()
  from used u;
  get diagnostics _n = row_count;
  return _n;
end;
$$;

revoke execute on function public.create_test_event(), public.reset_test_event(uuid), public.delete_test_event(uuid), public.test_door_burst(uuid, integer) from public, anon;
grant execute on function public.create_test_event(), public.reset_test_event(uuid), public.delete_test_event(uuid), public.test_door_burst(uuid, integer) to authenticated, service_role;
revoke execute on function private.is_test_user(), private.is_test_profile(uuid), private.check_world(uuid), private.pickup_open(time, time), private.skip_test_mail(),
  private.test_account(text, text, public.app_role, uuid), private.test_name(integer), private.wipe_test_event(uuid), private.fill_test_event(uuid, uuid) from public;
