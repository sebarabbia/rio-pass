-- RIO REWARDS, ajustes después de la revisión.

-- Rachas: cada ingreso solo mira esa fecha y las que le siguen (por si se valida tarde una
-- anterior). Antes, al subir el valor de una racha se completaba también la de noches viejas.
create or replace function private.award_streaks(_user uuid, _season uuid, _event uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _rules public.points_rules;
  _ev record;
  _run integer := 0;
  _pts integer;
  _dates integer := 0;
  _attended integer := 0;
  _future boolean := false;
  _last uuid;
  _from timestamptz;
begin
  select * into _rules from public.points_rules where id;
  select starts_at into _from from public.events where id = _event;
  for _ev in
    select e.id, e.starts_at,
           exists (select 1 from public.attendances a where a.event_id = e.id and a.user_id = _user) as went
    from public.events e
    where e.status = 'publicado' and private.event_season(e.id) = _season
    order by e.starts_at, e.id
  loop
    if _ev.starts_at > now() and not _ev.went then
      _future := true;
      continue;
    end if;
    _dates := _dates + 1;
    _last := _ev.id;
    if _ev.went then
      _run := _run + 1;
      _attended := _attended + 1;
      if _run >= 2 and _ev.starts_at >= _from then
        _pts := case _run when 2 then _rules.racha_2 when 3 then _rules.racha_3 when 4 then _rules.racha_4 else _rules.racha_5 end;
        if coalesce(_pts, 0) > 0 then
          insert into public.points_ledger (user_id, season_id, points, reason, event_id, note, created_by)
          values (_user, _season, _pts, 'racha', _ev.id, _run || ' fechas seguidas', null)
          on conflict (user_id, event_id) where reason = 'racha'
          do update set points = excluded.points, note = excluded.note
          where public.points_ledger.points < excluded.points;
        end if;
      end if;
    else
      _run := 0;
    end if;
  end loop;

  -- Si todavía hay fechas en borrador por venir, la temporada no terminó.
  _future := _future or exists (
    select 1 from public.events e
    where e.status = 'borrador' and e.starts_at > now() and private.event_season(e.id) = _season
  );
  if not _future and _dates >= 2 and _attended = _dates and coalesce(_rules.asistencia_perfecta, 0) > 0 then
    insert into public.points_ledger (user_id, season_id, points, reason, event_id, note, created_by)
    values (_user, _season, _rules.asistencia_perfecta, 'asistencia_perfecta', _last, 'Fuiste a todas las fechas de la temporada', null)
    on conflict (user_id, season_id) where reason = 'asistencia_perfecta' do nothing;
  end if;
end;
$$;

revoke all on function private.award_streaks(uuid, uuid, uuid) from public;

create or replace function private.award_attendance_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  _season uuid;
  _points integer;
begin
  begin
    _season := private.event_season(new.event_id);
    if _season is null then
      return new;
    end if;
    select asistencia into _points from public.points_rules where id;
    if coalesce(_points, 0) > 0 then
      insert into public.points_ledger (user_id, season_id, points, reason, event_id, created_by)
      values (new.user_id, _season, _points, 'asistencia', new.event_id, null)
      on conflict (user_id, event_id) where reason = 'asistencia' do nothing;
    end if;
    perform private.award_streaks(new.user_id, _season, new.event_id);
  exception when others then
    raise warning 'award_attendance_points (%/%): %', new.event_id, new.user_id, sqlerrm;
  end;
  return new;
end;
$$;

drop function private.award_streaks(uuid, uuid);

-- El tope de QR sin cargo de una fecha ahora también lo ocupan las entradas canjeadas.
create or replace function public.rrpp_event_status()
returns table (
  event_id uuid, enabled boolean, quota integer, used integer, cap integer, cap_used integer,
  pass_code text, manager_name text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
begin
  if not private.has_role('rrpp') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return query
    select e.id,
           coalesce(a.enabled, false),
           case when coalesce(a.enabled, false) then e.rrpp_invite_quota + a.extra else 0 end,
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
$$;

create or replace function public.cancel_redemption(_redemption_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
    update public.rewards set stock = stock + 1 where id = _child.reward_id and stock is not null;
  end if;
  if _r.reward_id is not null then
    update public.rewards set stock = stock + 1 where id = _r.reward_id and stock is not null;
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
$$;

-- Cada pedido guarda con qué canje se hizo el descuento. reward_redemptions.order_id no alcanza:
-- si la persona vuelve a tocar pagar, pasa al pedido nuevo aunque después se pague el anterior.
alter table public.orders
  add column redemption_id uuid references public.reward_redemptions (id) on delete set null;
comment on column public.orders.redemption_id is 'RIO REWARDS: canje del descuento aplicado en este pedido.';
create index orders_redemption_idx on public.orders (redemption_id);

create or replace function public.create_ticket_order(_buyer uuid, _event_id uuid, _items jsonb, _redemption_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
begin
  select * into _buyer_profile from public.profiles where id = _buyer;
  if not found then
    raise exception 'comprador_inexistente';
  end if;
  select * into _event from public.events where id = _event_id;
  if not found or _event.status <> 'publicado' then
    raise exception 'evento_no_disponible';
  end if;
  if jsonb_typeof(_items) <> 'array' or jsonb_array_length(_items) = 0 then
    raise exception 'pedido_vacio';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('venta:' || _event_id::text, 0));

  if (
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
    select (x->>'ticket_type_id')::uuid as ticket_type_id, sum((x->>'quantity')::integer) as quantity
    from jsonb_array_elements(_items) x
    group by 1
  loop
    if _item.quantity is null or _item.quantity < 1 then
      raise exception 'cantidad_invalida';
    end if;
    select * into _tt from public.ticket_types where id = _item.ticket_type_id and event_id = _event_id;
    if not found or not private.ticket_type_on_sale(_tt, _event) then
      raise exception 'sector_no_disponible';
    end if;
    if _tt.quantity is not null then
      _taken := private.ticket_type_taken(_tt.id);
      if _taken + _item.quantity > _tt.quantity then
        raise exception 'sin_cupo';
      end if;
    end if;
    _count := _count + _item.quantity;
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
  end loop;

  if _count > 6 then
    raise exception 'maximo_por_compra';
  end if;

  -- Descuento RIO REWARDS: un canje de descuento por compra, sobre la entrada más cara.
  -- Va como su propia línea (cantidad 1, precio con descuento) para que Mercado Pago cobre lo mismo.
  if _redemption_id is not null then
    select * into _voucher from public.reward_redemptions where id = _redemption_id for update;
    if not found or _voucher.user_id <> _buyer or _voucher.kind <> 'descuento' or _voucher.status <> 'pendiente'
       or coalesce(_voucher.discount_percent, 0) <= 0 then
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

  insert into public.orders (user_id, event_id, kind, status, total, currency, expires_at, discount, redemption_id)
  values (_buyer, _event_id, 'entradas', 'pendiente', _total, 'ARS', _expires, _discount,
          case when _discount > 0 then _voucher.id end)
  returning id into _order_id;

  insert into public.order_items (order_id, ticket_type_id, name, quantity, unit_price)
  select _order_id, (l->>'ticket_type_id')::uuid, l->>'name', (l->>'quantity')::integer, (l->>'unit_price')::numeric
  from jsonb_array_elements(_lines) l;

  if _voucher.id is not null and _discount > 0 then
    update public.reward_redemptions set order_id = _order_id where id = _voucher.id;
  end if;

  return jsonb_build_object(
    'order_id', _order_id,
    'total', _total,
    'discount', _discount,
    'expires_at', _expires,
    'event_name', _event.name,
    'event_slug', _event.slug,
    'buyer_email', _buyer_profile.email,
    'buyer_name', _buyer_profile.full_name,
    'items', _lines,
    'superseded_preferences', to_jsonb(_superseded)
  );
end;
$$;

-- Un pago que llega con un descuento que ya no valía queda marcado para revisar.
create or replace function public.apply_mp_payment(_payment jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _ref text := _payment->>'external_reference';
  _mp_status text := _payment->>'status';
  _detail text := _payment->>'status_detail';
  _status public.payment_status;
  _order public.orders;
  _event_id uuid;
  _buyer public.profiles;
  _amount numeric(12, 2) := coalesce((_payment->>'transaction_amount')::numeric, 0);
  _refunded numeric(12, 2) := coalesce((_payment->>'transaction_amount_refunded')::numeric, 0);
  _currency text := coalesce(_payment->>'currency_id', 'ARS');
  _updated timestamptz := coalesce((_payment->>'date_last_updated')::timestamptz, now());
  _pid uuid;
  _item record;
  _issued integer := 0;
  _oversold boolean := false;
  _tt public.ticket_types;
  _other_approved boolean;
  _season uuid;
  _compra integer;
  _other_order uuid;
begin
  if _ref is null or _ref !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return jsonb_build_object('ignored', 'sin_pedido');
  end if;
  if (_payment->>'id') is null then
    return jsonb_build_object('ignored', 'sin_id');
  end if;

  select event_id into _event_id from public.orders where id = _ref::uuid;
  if _event_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('venta:' || _event_id::text, 0));
  end if;

  select * into _order from public.orders where id = _ref::uuid for update;
  if not found or _order.kind <> 'entradas' then
    return jsonb_build_object('ignored', 'pedido_inexistente');
  end if;

  _status := case
    when _mp_status = 'approved' then 'aprobado'
    when _mp_status = 'in_mediation' then 'aprobado'
    when _mp_status = 'charged_back' and _detail = 'reimbursed' then 'aprobado'
    when _mp_status in ('refunded', 'charged_back') then 'reembolsado'
    when _mp_status = 'rejected' then 'rechazado'
    when _mp_status = 'cancelled' then 'cancelado'
    else 'pendiente'
  end::public.payment_status;

  insert into public.payments (order_id, user_id, provider, provider_payment_id, status, status_detail, amount, currency, raw)
  values (_order.id, _order.user_id, 'mercadopago', _payment->>'id', _status, _detail, _amount, _currency, _payment)
  on conflict (provider_payment_id) do update
    set status = case when public.payments.status = 'aprobado' and excluded.status = 'pendiente' then public.payments.status else excluded.status end,
        status_detail = excluded.status_detail,
        amount = excluded.amount,
        currency = excluded.currency,
        raw = excluded.raw
    where _updated >= coalesce((public.payments.raw->>'date_last_updated')::timestamptz, '-infinity'::timestamptz)
  returning id into _pid;
  if _pid is null then
    return jsonb_build_object('ignored', 'aviso_viejo', 'order_id', _order.id);
  end if;

  select exists (
    select 1 from public.payments p
    where p.order_id = _order.id and p.status = 'aprobado' and p.provider_payment_id <> _payment->>'id'
  ) into _other_approved;

  if _status = 'aprobado' then
    if _mp_status = 'in_mediation' then
      update public.orders set attention = 'en_disputa' where id = _order.id;
    end if;

    if _order.status in ('pagado', 'entregado', 'reembolsado') then
      if _other_approved then
        update public.orders set attention = 'pago_duplicado' where id = _order.id;
      end if;
      return jsonb_build_object('order_id', _order.id, 'order_status', _order.status);
    end if;

    if _currency <> _order.currency or (_amount - _refunded) < _order.total then
      update public.orders
      set attention = case when _refunded > 0 then 'reembolso_parcial' else 'monto_distinto' end
      where id = _order.id;
      return jsonb_build_object('order_id', _order.id, 'order_status', _order.status, 'attention', 'monto_distinto');
    end if;
    if exists (select 1 from public.order_items where order_id = _order.id and ticket_type_id is null) then
      update public.orders set attention = 'sin_sector' where id = _order.id;
      return jsonb_build_object('order_id', _order.id, 'order_status', _order.status, 'attention', 'sin_sector');
    end if;

    select * into _buyer from public.profiles where id = _order.user_id;
    for _item in select * from public.order_items where order_id = _order.id loop
      select * into _tt from public.ticket_types where id = _item.ticket_type_id;
      if _tt.quantity is not null
         and (_order.status = 'cancelado' or _order.expires_at is null or _order.expires_at <= now())
         and private.ticket_type_taken(_tt.id) + _item.quantity > _tt.quantity then
        _oversold := true;
      end if;
      insert into public.tickets (event_id, user_id, holder_name, holder_email, kind, ticket_type_id, order_id, issued_by)
      select _order.event_id, _order.user_id, nullif(_buyer.full_name, ''), _buyer.email, 'entrada', _item.ticket_type_id, _order.id, null
      from generate_series(1, _item.quantity);
      _issued := _issued + _item.quantity;
    end loop;

    update public.orders
    set status = 'pagado',
        paid_at = coalesce((_payment->>'date_approved')::timestamptz, now()),
        attention = case
          when _oversold then 'sin_cupo'
          when _mp_status = 'in_mediation' then 'en_disputa'
          when _refunded > 0 then 'reembolso_parcial'
          else attention end
    where id = _order.id;

    -- RIO REWARDS: puntos por entrada anticipada y descuento usado.
    -- El descuento lo consume el primer pago que entra, aunque otro pedido lo haya reservado después.
    if _order.redemption_id is not null then
      update public.reward_redemptions
      set status = 'usado', used_at = now(), order_id = _order.id
      where id = _order.redemption_id and status = 'pendiente';
      -- Ya no estaba: se usó en otra compra o se canceló. Se emite igual y se avisa en Vendidas.
      if not found then
        update public.orders set attention = coalesce(attention, 'descuento_repetido') where id = _order.id;
      end if;
    end if;
    begin
      _season := private.event_season(_order.event_id);
      select compra into _compra from public.points_rules where id;
      if _season is not null and coalesce(_compra, 0) > 0 and _order.total > 0 then
        insert into public.points_ledger (user_id, season_id, points, reason, event_id, order_id, ticket_id, note, created_by)
        select _order.user_id, _season, _compra, 'compra', _order.event_id, _order.id, t.id, 'Entrada anticipada', null
        from public.tickets t
        where t.order_id = _order.id
        on conflict (ticket_id) where reason = 'compra' do nothing;
      end if;
    exception when others then
      raise warning 'apply_mp_payment puntos (%): %', _order.id, sqlerrm;
    end;

    return jsonb_build_object('order_id', _order.id, 'order_status', 'pagado', 'issued', _issued, 'oversold', _oversold);
  end if;

  if _status = 'reembolsado' and _order.status in ('pagado', 'entregado') then
    if _other_approved then
      update public.orders set attention = 'pago_duplicado' where id = _order.id;
      return jsonb_build_object('order_id', _order.id, 'order_status', _order.status);
    end if;
    -- Al anular, un trigger descuenta los puntos de compra de cada entrada.
    update public.tickets set status = 'anulado' where order_id = _order.id and status = 'valido';
    update public.orders
    set status = 'reembolsado',
        attention = case
          when exists (select 1 from public.tickets where order_id = _order.id and status = 'usado') then 'reembolso_con_uso'
          when _mp_status = 'charged_back' then 'contracargo'
          else attention end
    where id = _order.id;
    -- El descuento vuelve a quedar disponible, salvo que otra compra paga también lo haya usado.
    select o.id into _other_order
    from public.orders o
    where o.redemption_id = _order.redemption_id and o.id <> _order.id and o.status in ('pagado', 'entregado')
    order by o.paid_at
    limit 1;
    update public.reward_redemptions
    set status = case when _other_order is null then 'pendiente' else 'usado' end::public.redemption_status,
        used_at = case when _other_order is null then null else used_at end,
        order_id = _other_order
    where id = _order.redemption_id and order_id = _order.id and status = 'usado';
    -- Esa otra compra pasa a ser la que usa el descuento: ya no hay nada que revisar en ella.
    update public.orders set attention = null where id = _other_order and attention = 'descuento_repetido';
    return jsonb_build_object('order_id', _order.id, 'order_status', 'reembolsado');
  end if;

  return jsonb_build_object('order_id', _order.id, 'order_status', _order.status, 'payment_status', _status);
end;
$$;

-- Al anular una entrada canjeada (o eliminar su fecha) vuelve lo que costó.
create or replace function private.ticket_voided_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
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
        update public.rewards set stock = stock + 1 where id = _r.reward_id and stock is not null;
      end if;
    end if;
  exception when others then
    raise warning 'ticket_voided_points (%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

-- Si la fecha se cancela o se elimina, las entradas canjeadas sin usar se anulan: el trigger de
-- arriba devuelve lo que costaron. Va en la base para que sea todo o nada con el cambio de la fecha.
create function private.event_closed_rewards()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.tickets set status = 'anulado'
  where event_id = old.id and kind = 'premio' and status = 'valido';
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;
revoke all on function private.event_closed_rewards() from public;

create trigger events_cancelled_rewards
after update of status on public.events
for each row when (new.status = 'cancelado' and old.status is distinct from new.status)
execute function private.event_closed_rewards();

create trigger events_deleted_rewards
before delete on public.events
for each row execute function private.event_closed_rewards();

-- Vista previa del QR: si la fecha solo tiene flyer cuadrado, se usa ese.
create or replace function public.get_ticket_by_code(_code text)
returns table (
  kind public.ticket_kind,
  status public.ticket_status,
  holder_name text,
  sector text,
  used_at timestamptz,
  event_name text,
  event_slug text,
  event_starts_at timestamptz,
  event_venue text,
  event_flyer_path text
)
language sql
stable
security definer
set search_path = ''
as $$
  select t.kind, t.status, coalesce(t.holder_name, p.full_name), tt.name, t.used_at,
         e.name, e.slug, e.starts_at, e.venue, coalesce(e.flyer_path, e.flyer_square_path)
  from public.tickets t
  join public.events e on e.id = t.event_id
  left join public.ticket_types tt on tt.id = t.ticket_type_id
  left join public.profiles p on p.id = t.user_id
  where t.code = _code
  limit 1;
$$;

-- La tabla de premios (con las probabilidades de la caja y el stock) es solo del panel. La web
-- pública usa rewards_catalog(), que no las incluye.
drop policy "rewards: activos públicos u organizador" on public.rewards;
create policy "rewards: organizador ve" on public.rewards
  for select to authenticated
  using ((select private.has_role('organizador'::public.app_role)));
revoke all on public.rewards from anon;

-- Horario de retiro de los canjes propios sin usar (para Mi cuenta), aunque el premio esté pausado.
create function public.my_redemption_windows()
returns table (redemption_id uuid, window_start time, window_end time)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, w.window_start, w.window_end
  from public.reward_redemptions r
  join public.rewards w on w.id = r.reward_id
  where r.user_id = (select auth.uid()) and r.status = 'pendiente' and r.kind = 'retiro';
$$;
revoke all on function public.my_redemption_windows() from public, anon;
grant execute on function public.my_redemption_windows() to authenticated;
