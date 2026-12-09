-- reveal_event más estricto: solo revela una fecha que sigue bloqueada y que tiene
-- su secreto guardado. Antes, sin fila en event_secrets, destrababa la fecha como
-- "Fecha secreta" vacía; y sobre una fecha ya destrabada podía pisar lo público con
-- un secreto viejo que hubiera quedado.
create or replace function public.reveal_event(_event_id uuid)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  _secret public.event_secrets;
  _slug text;
begin
  if not private.has_role('organizador'::public.app_role) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;

  select * into _secret from public.event_secrets where event_id = _event_id for update;
  if not found then
    raise exception 'sin_secreto';
  end if;

  update public.events
  set name = _secret.name,
      description = _secret.description,
      flyer_path = _secret.flyer_path,
      is_locked = false,
      hint = null
  where id = _event_id and is_locked
  returning slug into _slug;

  if _slug is null then
    raise exception 'no_esta_bloqueada';
  end if;

  delete from public.event_secrets where event_id = _event_id;
  return _slug;
end;
$$;

revoke execute on function public.reveal_event(uuid) from public, anon;
grant execute on function public.reveal_event(uuid) to authenticated;
