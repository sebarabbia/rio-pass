-- Panel nuevo (/panel): números de cada fecha, premios por temporada y cambio de
-- temporada actual en un solo paso.

-- ---------------------------------------------------------------------------
-- 1. Números de una fecha para el Resumen del panel (solo organizadores).
--    Origen de cada QR: "compra" (tiene pedido), "rrpp" (invitado de un RRPP),
--    "organizador" (cortesía del panel) o "pase" (el QR propio de cada RRPP
--    habilitado, que no es un invitado). Los anulados no cuentan. Días y franjas
--    en hora argentina.
-- ---------------------------------------------------------------------------
create or replace function public.event_dashboard(_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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
        'pase', count(*) filter (where origin = 'pase')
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
               'used', coalesce(c.used, 0)
             ) order by tt.sort_order, tt.name)
      from public.ticket_types tt
      left join (
        select ticket_type_id,
               count(*) filter (where origin = 'compra') as compra,
               count(*) filter (where origin = 'organizador') as organizador,
               count(*) filter (where origin = 'rrpp') as rrpp,
               count(*) filter (where origin = 'pase') as pase,
               count(*) filter (where status = 'usado') as used
        from live group by ticket_type_id
      ) c on c.ticket_type_id = tt.id
      where tt.event_id = _event_id and (tt.is_active or c.ticket_type_id is not null)
    ), '[]'::jsonb),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'compra', d.compra, 'organizador', d.organizador, 'rrpp', d.rrpp) order by d.day)
      from (
        select (created_at at time zone _tz)::date as day,
               count(*) filter (where origin = 'compra') as compra,
               count(*) filter (where origin = 'organizador') as organizador,
               count(*) filter (where origin = 'rrpp') as rrpp
        from live group by 1
      ) d
    ), '[]'::jsonb),
    'revenue', (
      select jsonb_build_object('total', coalesce(sum(o.total), 0), 'orders', count(*))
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
    ), '[]'::jsonb)
  ) into _result;

  return _result;
end;
$$;

revoke execute on function public.event_dashboard(uuid) from public, anon;
grant execute on function public.event_dashboard(uuid) to authenticated;

-- Para listar las fechas de una temporada con sus números sin traer cada ticket.
create or replace function public.season_event_numbers(_season_id uuid)
returns table (event_id uuid, issued integer, sold integer, courtesies integer, entries integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_role('organizador'::public.app_role) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return query
    select e.id,
           coalesce(t.issued, 0)::integer,
           coalesce(t.sold, 0)::integer,
           coalesce(t.courtesies, 0)::integer,
           coalesce(s.entries, 0)::integer
    from public.events e
    left join (
      select tk.event_id,
             count(*) as issued,
             count(*) filter (where tk.order_id is not null) as sold,
             count(*) filter (where tk.order_id is null and tk.kind = 'invitacion') as courtesies
      from public.tickets tk
      where tk.status <> 'anulado'
      group by tk.event_id
    ) t on t.event_id = e.id
    left join (
      select sc.event_id, count(*) as entries
      from public.access_scans sc
      where sc.result = 'permitido'
      group by sc.event_id
    ) s on s.event_id = e.id
    where (_season_id is null and e.season_id is null) or e.season_id = _season_id;
end;
$$;

revoke execute on function public.season_event_numbers(uuid) from public, anon;
grant execute on function public.season_event_numbers(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. Premios de cada temporada (por liga y rango de puestos). Se ven en /ranking.
-- ---------------------------------------------------------------------------
create table public.season_prizes (
  id            uuid primary key default gen_random_uuid(),
  season_id     uuid not null references public.seasons (id) on delete cascade,
  league        text not null default 'clientes' check (league in ('clientes', 'rrpp')),
  position_from integer not null check (position_from between 1 and 1000),
  position_to   integer not null,
  title         text not null check (char_length(title) between 2 and 80),
  description   text not null default '' check (char_length(description) <= 300),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint season_prizes_rango check (position_to between position_from and 1000)
);

create index season_prizes_season_idx on public.season_prizes (season_id, league, position_from);

create trigger season_prizes_set_updated_at
  before update on public.season_prizes
  for each row execute function private.set_updated_at();

alter table public.season_prizes enable row level security;

create policy "season_prizes: lectura pública" on public.season_prizes
  for select to anon, authenticated using (true);
create policy "season_prizes: organizador crea" on public.season_prizes
  for insert to authenticated with check ((select private.has_role('organizador'::public.app_role)));
create policy "season_prizes: organizador edita" on public.season_prizes
  for update to authenticated
  using ((select private.has_role('organizador'::public.app_role)))
  with check ((select private.has_role('organizador'::public.app_role)));
create policy "season_prizes: organizador borra" on public.season_prizes
  for delete to authenticated using ((select private.has_role('organizador'::public.app_role)));

revoke all on public.season_prizes from anon, authenticated;
grant select on public.season_prizes to anon, authenticated;
grant insert, update, delete on public.season_prizes to authenticated;

-- ---------------------------------------------------------------------------
-- 3. Marcar la temporada actual en una sola transacción (antes eran dos updates).
-- ---------------------------------------------------------------------------
create or replace function public.set_current_season(_season_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not private.has_role('organizador'::public.app_role) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if not exists (select 1 from public.seasons where id = _season_id) then
    raise exception 'temporada_inexistente';
  end if;
  update public.seasons set is_current = false where is_current and id <> _season_id;
  update public.seasons set is_current = true where id = _season_id;
end;
$$;

revoke execute on function public.set_current_season(uuid) from public, anon;
grant execute on function public.set_current_season(uuid) to authenticated;
