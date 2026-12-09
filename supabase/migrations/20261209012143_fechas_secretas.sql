-- Fechas secretas: la web muestra la fecha "bloqueada" (día, hora, lugar y una pista)
-- sin revelar de qué se trata. El nombre, la descripción y el flyer reales viven en
-- event_secrets, que solo leen los organizadores: así no se filtran ni por la API
-- pública (events es legible por cualquiera cuando está publicado).

alter table public.events
  add column is_locked boolean not null default false,
  add column hint text;

alter table public.events
  add constraint events_hint_largo check (hint is null or char_length(hint) between 1 and 160),
  -- Mientras está bloqueada, lo público no puede delatar la temática.
  add constraint events_bloqueada_sin_pistas check (
    not is_locked or (name = 'Fecha secreta' and description = '' and flyer_path is null)
  );

comment on column public.events.is_locked is 'Fecha secreta: el nombre, la descripción y el flyer reales están en event_secrets hasta que se revela.';
comment on column public.events.hint is 'Pista pública de una fecha secreta.';

create table public.event_secrets (
  event_id uuid primary key references public.events (id) on delete cascade,
  name text not null check (char_length(name) between 2 and 120),
  description text not null default '' check (char_length(description) <= 4000),
  flyer_path text
);

comment on table public.event_secrets is 'Nombre, descripción y flyer reales de las fechas secretas. Solo organizadores.';

alter table public.event_secrets enable row level security;

create policy "event_secrets: solo organizador" on public.event_secrets
  for all to authenticated
  using ((select private.has_role('organizador'::public.app_role)))
  with check ((select private.has_role('organizador'::public.app_role)));

revoke all on public.event_secrets from anon, authenticated;
grant select, insert, update, delete on public.event_secrets to authenticated;

-- Revelar: el nombre, la descripción y el flyer reales pasan a la fecha en una sola
-- transacción. Corre con los permisos de quien llama (RLS: solo organizadores).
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

  update public.events
  set name = coalesce(_secret.name, name),
      description = coalesce(_secret.description, description),
      flyer_path = coalesce(_secret.flyer_path, flyer_path),
      is_locked = false,
      hint = null
  where id = _event_id
  returning slug into _slug;

  if _slug is null then
    raise exception 'evento_inexistente';
  end if;

  delete from public.event_secrets where event_id = _event_id;
  return _slug;
end;
$$;

revoke execute on function public.reveal_event(uuid) from public, anon;
grant execute on function public.reveal_event(uuid) to authenticated;
