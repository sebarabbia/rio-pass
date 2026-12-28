-- Rio Pass · link de ticket amigo.
--
-- El ticket amigo deja de ofrecerse en la página de la fecha. Ahora cada ticket que lo tiene activado
-- lleva un link secreto: quien lo abre compra esa entrada con el descuento. El código vive en una tabla
-- que solo leen los organizadores, y se puede cambiar si se filtra (el link anterior deja de andar).

-- Precio con el descuento de amigos. Igual que friendPrice en lib/sales-shared.ts.
create function private.friend_price(_price numeric, _percent smallint)
returns numeric language sql immutable set search_path = '' as $$
  select _price - round(_price * _percent / 100.0)
$$;
revoke execute on function private.friend_price(numeric, smallint) from public;

-- 16 letras y números: sin símbolos, para que WhatsApp tome el link entero.
create function private.friend_code()
returns text language sql volatile set search_path = '' as $$
  select translate(encode(extensions.gen_random_bytes(12), 'base64'), '+/', 'xy')
$$;
revoke execute on function private.friend_code() from public;

create table public.friend_links (
  ticket_type_id uuid primary key references public.ticket_types (id) on delete cascade,
  code text not null unique,
  percent smallint not null,
  created_at timestamptz not null default now()
);
comment on table public.friend_links is 'Link de ticket amigo de cada ticket: código secreto y descuento (copia de ticket_types.friend_percent, que la web no puede leer). Lo mantiene el trigger de ticket_types.';
alter table public.friend_links enable row level security;
revoke all on public.friend_links from anon, authenticated;
grant select on public.friend_links to authenticated;
create policy "friend_links: solo organizador" on public.friend_links
  for select to authenticated using ((select private.has_role('organizador')));

-- Activar el ticket amigo crea el link; cambiar el descuento lo conserva; apagarlo lo borra (al volver a activarlo, el link es otro).
create function private.sync_friend_link()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.friend_percent is null then
    delete from public.friend_links where ticket_type_id = new.id;
  else
    insert into public.friend_links (ticket_type_id, code, percent) values (new.id, private.friend_code(), new.friend_percent)
    on conflict (ticket_type_id) do update set percent = excluded.percent;
  end if;
  return null;
end;
$$;
revoke execute on function private.sync_friend_link() from public;
create trigger ticket_types_friend_link_new after insert on public.ticket_types
  for each row when (new.friend_percent is not null) execute function private.sync_friend_link();
create trigger ticket_types_friend_link after update of friend_percent on public.ticket_types
  for each row when (new.friend_percent is distinct from old.friend_percent) execute function private.sync_friend_link();
insert into public.friend_links (ticket_type_id, code, percent)
select id, private.friend_code(), friend_percent from public.ticket_types where friend_percent is not null;

-- Link nuevo: el anterior deja de andar.
create function public.reset_friend_link(_ticket_type_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  _code text;
begin
  if not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  update public.friend_links set code = private.friend_code(), created_at = now()
  where ticket_type_id = _ticket_type_id returning code into _code;
  return _code;
end;
$$;
revoke execute on function public.reset_friend_link(uuid) from public, anon;
grant execute on function public.reset_friend_link(uuid) to authenticated, service_role;

-- Con qué link se compró: si el pago no sale, se vuelve a ese mismo precio.
alter table public.orders add column friend_code text;

-- Lo que se ve en la página de la fecha: ya sin el ticket amigo.
drop function public.event_ticket_offer(uuid);
CREATE OR REPLACE FUNCTION public.event_ticket_offer(_event_id uuid)
 RETURNS TABLE(ticket_type_id uuid, name text, description text, price numeric, available integer, on_sale boolean, service_fee_percent numeric, sales_start_at timestamptz)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select tt.id, tt.name, nullif(btrim(coalesce(tt.description, '')), ''), tt.price,
         case when tt.quantity is null then null
              else greatest(tt.quantity - private.ticket_type_taken(tt.id), 0) end,
         private.ticket_type_on_sale(tt, e),
         e.service_fee_percent, tt.sales_start_at
  from public.ticket_types tt
  join public.events e on e.id = tt.event_id
  where tt.event_id = _event_id and e.status = 'publicado' and tt.is_active and tt.price > 0
    and not tt.sale_paused
  order by tt.sort_order, tt.name
$function$;
revoke execute on function public.event_ticket_offer(uuid) from public;
grant execute on function public.event_ticket_offer(uuid) to anon, authenticated, service_role;

-- Lo que se ve al abrir un link de amigos. Nada si el código no es el vigente o el ticket no se vende.
create function public.friend_ticket_offer(_code text)
returns table(event_slug text, ticket_type_id uuid, name text, description text, price numeric, full_price numeric, available integer, on_sale boolean, service_fee_percent numeric, sales_start_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select e.slug, tt.id, tt.name, nullif(btrim(coalesce(tt.description, '')), ''),
         private.friend_price(tt.price, tt.friend_percent), tt.price,
         case when tt.quantity is null then null
              else greatest(tt.quantity - private.ticket_type_taken(tt.id), 0) end,
         private.ticket_type_on_sale(tt, e), e.service_fee_percent, tt.sales_start_at
  from public.friend_links l
  join public.ticket_types tt on tt.id = l.ticket_type_id
  join public.events e on e.id = tt.event_id
  where l.code = _code and tt.friend_percent is not null
    and e.status = 'publicado' and tt.is_active and tt.price > 0 and not tt.sale_paused
$$;
revoke execute on function public.friend_ticket_offer(text) from public;
grant execute on function public.friend_ticket_offer(text) to anon, authenticated, service_role;

-- La compra: el precio de amigos sale del código del link, no de llevar otra entrada.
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
  _price numeric(12, 2);
  _friend_code text;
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

  -- `asked` junta lo pedido de cada tipo, con y sin link de amigos: salen del mismo cupo.
  for _item in
    select i.*, sum(i.quantity) over (partition by i.ticket_type_id) as asked
    from (
      select (x->>'ticket_type_id')::uuid as ticket_type_id, nullif(x->>'friend_code', '') as friend_code,
             sum(coalesce((x->>'quantity')::integer, 0)) as quantity, min(coalesce((x->>'quantity')::integer, 0)) as least,
             sum(coalesce((x->>'friend')::integer, 0)) as old_friend
      from jsonb_array_elements(_items) x
      group by 1, 2
    ) i
  loop
    if _item.least < 1 then
      raise exception 'cantidad_invalida';
    end if;
    -- Una página abierta desde antes, con el ticket amigo a la vista de todos: ya no se vende así.
    if _item.old_friend <> 0 then
      raise exception 'amigo_no_disponible';
    end if;
    select * into _tt from public.ticket_types where id = _item.ticket_type_id and event_id = _event_id;
    if not found or not private.ticket_type_on_sale(_tt, _event) then
      raise exception 'sector_no_disponible';
    end if;
    _price := _tt.price;
    if _item.friend_code is not null then
      -- Precio de amigos: solo con el código vigente del link de ese ticket.
      if _tt.friend_percent is null or not exists (
        select 1 from public.friend_links l where l.ticket_type_id = _tt.id and l.code = _item.friend_code
      ) then
        raise exception 'amigo_no_disponible';
      end if;
      _price := private.friend_price(_tt.price, _tt.friend_percent);
      _friend_code := _item.friend_code;
    end if;
    if _tt.quantity is not null then
      _taken := private.ticket_type_taken(_tt.id);
      if _taken + _item.asked > _tt.quantity then
        raise exception 'sin_cupo';
      end if;
    end if;
    _count := _count + _item.quantity;
    _total := _total + _price * _item.quantity;
    -- El descuento de RIO REWARDS no se suma al precio de amigos.
    if _item.friend_code is null and _price > _best_price then
      _best_price := _price;
      _best := jsonb_array_length(_lines);
    end if;
    _lines := _lines || jsonb_build_object(
      'ticket_type_id', _tt.id,
      'name', case when _item.friend_code is null then _tt.name else left(_tt.name, 105) || ' · ticket amigo' end,
      'quantity', _item.quantity,
      'unit_price', _price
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

  insert into public.orders (user_id, event_id, kind, status, total, currency, expires_at, discount, redemption_id, service_fee, friend_code)
  values (_buyer, _event_id, 'entradas', 'pendiente', _total, 'ARS', _expires, _discount,
          case when _discount > 0 then _voucher.id end, _fee, _friend_code)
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
