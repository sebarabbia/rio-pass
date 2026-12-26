-- El ranking calculaba, por cada persona con puntos, a qué temporada pertenece cada fecha, y revisaba el
-- rol de staff en cada movimiento. Con 800 personas y 45.000 movimientos tardaba medio segundo en cada
-- visita a RIO REWARDS y a Mi cuenta. Ahora cada cosa se calcula una sola vez: menos de 10 ms.
-- El resultado es el mismo.
create or replace function private.rewards_standings(_season_id uuid)
returns table (user_id uuid, points bigint, attendances bigint, pos bigint)
language sql
stable
security definer
set search_path = ''
as $$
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
$$;
revoke all on function private.rewards_standings(uuid) from public;
