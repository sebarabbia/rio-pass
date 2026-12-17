-- El QR propio de cada RRPP (kind = 'rrpp') no es un invitado: va aparte como "pase"
-- y no suma en las cortesías ni en el ranking de RRPP de la fecha.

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

