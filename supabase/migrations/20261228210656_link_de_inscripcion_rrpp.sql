-- Rio Pass · link de inscripción para RRPP.
--
-- Cada organizador tiene un link secreto (/sumate/<código>). Quien lo abre y entra con su cuenta
-- queda como RRPP a cargo de ese organizador. No recibe ningún QR: se siguen entregando por fecha.
-- Si el link se filtra, el organizador lo cambia y el anterior deja de andar.

-- Usuario de Instagram, sin @ y en minúsculas. Lo completa el RRPP al inscribirse; lo ven él y los organizadores.
alter table public.profiles add column instagram text check (instagram ~ '^[a-z0-9._]{1,30}$');

create table public.rrpp_links (
  manager_id uuid primary key references public.profiles (id) on delete cascade,
  code text not null unique default private.friend_code(),
  created_at timestamptz not null default now()
);
comment on table public.rrpp_links is 'Link de inscripción de RRPP de cada organizador. Solo se lee y se cambia con my_rrpp_link y reset_rrpp_link.';
alter table public.rrpp_links enable row level security;
revoke all on public.rrpp_links from anon, authenticated;

-- A qué organizador lleva un código. Null si no es el vigente o esa persona ya no organiza.
create function private.rrpp_link_manager(_code text)
returns uuid language sql stable security definer set search_path = '' as $$
  select l.manager_id
  from public.rrpp_links l
  join public.user_roles r on r.user_id = l.manager_id and r.role = 'organizador'
  where l.code = _code
$$;
revoke execute on function private.rrpp_link_manager(text) from public;

-- El link del organizador que llama; la primera vez lo crea.
create function public.my_rrpp_link()
returns text language plpgsql security definer set search_path = '' as $$
begin
  if not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  insert into public.rrpp_links (manager_id) values (auth.uid()) on conflict do nothing;
  return (select code from public.rrpp_links where manager_id = auth.uid());
end;
$$;

-- Link nuevo: el anterior deja de andar. Los que ya se sumaron siguen siendo RRPP.
create function public.reset_rrpp_link()
returns text language plpgsql security definer set search_path = '' as $$
declare
  _code text;
begin
  if not private.has_role('organizador') then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  insert into public.rrpp_links (manager_id) values (auth.uid())
  on conflict (manager_id) do update set code = private.friend_code(), created_at = now()
  returning code into _code;
  return _code;
end;
$$;

-- ¿El link anda? Sin decir de quién es: se puede abrir sin cuenta y no se muestra quién es del staff.
create function public.rrpp_link_valid(_code text)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.rrpp_link_manager(_code) is not null
$$;

-- La persona que llama se suma como RRPP con el código del link.
create function public.join_rrpp(_code text, _full_name text, _phone text, _instagram text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  _uid uuid := auth.uid();
  _manager uuid := private.rrpp_link_manager(_code);
  _name text := btrim(regexp_replace(coalesce(_full_name, ''), '\s+', ' ', 'g'));
  _tel text := btrim(coalesce(_phone, ''));
  -- Acepta "@usuario", "usuario" o el link del perfil.
  _ig text := regexp_replace(regexp_replace(regexp_replace(lower(btrim(coalesce(_instagram, ''))),
    '^(https?://)?([a-z]+\.)?instagram\.com/', ''), '[/?#].*$', ''), '^@\s*', '');
  _profile public.profiles;
  _role public.app_role;
begin
  if _uid is null then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if _manager is null then
    raise exception 'link_invalido';
  end if;
  if char_length(_name) not between 2 and 80 then
    raise exception 'nombre_invalido';
  end if;
  if _tel !~ '^[+\d][\d\s()-]{5,29}$' or char_length(regexp_replace(_tel, '\D', '', 'g')) < 8 then
    raise exception 'telefono_invalido';
  end if;
  if _ig !~ '^[a-z0-9._]{1,30}$' or _ig !~ '[a-z0-9]' then
    raise exception 'instagram_invalido';
  end if;

  -- Bloquea el perfil: tocar dos veces el botón no choca.
  select * into _profile from public.profiles where id = _uid for update;
  if not found or _profile.is_test then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select role into _role from public.user_roles where user_id = _uid and role <> 'cliente';
  if _role is not null and _role <> 'rrpp' then
    raise exception 'otro_perfil';
  end if;

  if _role is null then
    insert into public.user_roles (user_id, role, granted_by) values (_uid, 'rrpp', _manager);
    update public.profiles set full_name = _name, phone = _tel, instagram = _ig, manager_id = _manager where id = _uid;
  else
    -- Ya era RRPP: sigue con su organizador; solo toma uno si no tenía.
    update public.profiles set full_name = _name, phone = _tel, instagram = _ig, manager_id = coalesce(manager_id, _manager) where id = _uid;
  end if;
end;
$$;

revoke execute on function public.my_rrpp_link() from public, anon;
revoke execute on function public.reset_rrpp_link() from public, anon;
revoke execute on function public.join_rrpp(text, text, text, text) from public, anon;
revoke execute on function public.rrpp_link_valid(text) from public;
grant execute on function public.my_rrpp_link() to authenticated;
grant execute on function public.reset_rrpp_link() to authenticated;
grant execute on function public.join_rrpp(text, text, text, text) to authenticated;
grant execute on function public.rrpp_link_valid(text) to anon, authenticated;
