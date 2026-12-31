-- Va aparte y después de publicar la web: la anterior mostraría las cortesías entre las entradas a la venta.
-- Toda fecha tiene su cortesía general y su cortesía +25: valen hasta las 2:30, después pagan $5.000.

create function private.event_courtesy_types()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.add_courtesy_types(new.id);
  return null;
end;
$$;
revoke all on function private.event_courtesy_types() from public;
create trigger events_courtesy_types after insert on public.events
  for each row execute function private.event_courtesy_types();

select private.add_courtesy_types(id) from public.events;

-- Las cortesías sin usar de las fechas que vienen pasan al ticket de cortesía que les toca.
-- Los precios y los tickets a la venta no se tocan.
update public.tickets t
set ticket_type_id = c.id
from public.events e, public.ticket_types c
where e.id = t.event_id and e.starts_at > now() and t.kind = 'invitacion' and t.status = 'valido'
  and c.event_id = e.id and c.kind = 'cortesia'
  and c.name = case when (select tt.name from public.ticket_types tt where tt.id = t.ticket_type_id) ~* 'vip|\+ ?25'
                    then 'Cortesía +25' else 'Cortesía General' end;
