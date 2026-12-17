-- La lista de Eventos contaba como "Cortesías" también a los invitados de RRPP, mientras
-- que adentro de cada fecha (Resumen, Vendidas) cortesía = la que manda el panel. Ahora
-- las dos cuentan lo mismo: invitación sin RRPP.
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
             count(*) filter (where tk.order_id is null and tk.kind = 'invitacion' and tk.rrpp_id is null) as courtesies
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
