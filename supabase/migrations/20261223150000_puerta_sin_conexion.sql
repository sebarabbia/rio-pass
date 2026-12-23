-- =============================================================================
-- Rio Pass · Puerta a prueba de cortes
-- =============================================================================
-- Mil personas en 30 a 60 minutos, varios celulares y una señal que se corta.
--
-- 1. Reintentos seguros: cada lectura lleva un identificador que pone el celular. Si la
--    respuesta se pierde y se vuelve a mandar, la base devuelve la misma respuesta en vez
--    de decir "ya usado" a alguien que todavía no entró.
-- 2. Lista en el celular: door_sync baja los QR de la fecha (con el código cifrado en un
--    solo sentido: de la lista no se puede fabricar un QR) y después solo los cambios.
-- 3. Ingresos sin conexión: door_scan los registra al volver la señal, con su hora real.
--    Si ese QR ya había entrado por otro celular, queda marcado como duplicado.
-- 4. Un QR viejo de una entrada que se pasó a otra persona se reconoce como tal.
-- 5. Fuera de la noche se puede practicar: el QR se revisa pero no se gasta. Y un ingreso
--    marcado por error se deshace desde el mismo celular (queda anotado).
-- =============================================================================

-- ------------------------------------------------------------ Datos de cada lectura
alter table public.access_scans
  add column client_id uuid,
  add column device uuid,
  add column offline boolean not null default false,
  add column response jsonb,
  add column undone_by uuid references public.profiles (id) on delete set null,
  add column undone_at timestamptz;
comment on column public.access_scans.client_id is 'Identificador que pone el celular a cada lectura: un reintento no se registra dos veces.';
comment on column public.access_scans.device is 'Celular desde el que se leyó.';
comment on column public.access_scans.offline is 'El celular lo decidió con su lista, sin conexión, y lo mandó después.';
comment on column public.access_scans.response is 'Lo que se le contestó al celular: se repite igual si vuelve a preguntar.';
comment on column public.access_scans.undone_by is 'Quién deshizo este ingreso (reason = deshecho).';
create unique index access_scans_client_id_key on public.access_scans (client_id) where client_id is not null;
create index access_scans_avisos_idx on public.access_scans (event_id, reason) where reason in ('duplicado', 'qr_viejo', 'deshecho');
create index access_scans_undone_by_idx on public.access_scans (undone_by) where undone_by is not null;

-- Los cambios de una fecha desde la última vez que preguntó el celular.
create index tickets_event_updated_idx on public.tickets (event_id, updated_at);

-- ------------------------------------------------------------ Código cifrado en un solo sentido
create function private.code_hash(_code text)
returns text
language sql
immutable
strict
parallel safe
set search_path = ''
as $$
  select encode(sha256(convert_to(_code, 'UTF8')), 'hex')
$$;
revoke all on function private.code_hash(text) from public;

-- ------------------------------------------------------------ QR viejos de entradas pasadas
create table private.ticket_old_codes (
  code_hash  text primary key,
  ticket_id  uuid not null references public.tickets (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index ticket_old_codes_ticket_idx on private.ticket_old_codes (ticket_id);
comment on table private.ticket_old_codes is 'QR que dejaron de valer porque la entrada se pasó a otra persona (solo el código cifrado).';

create function private.remember_old_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into private.ticket_old_codes (code_hash, ticket_id)
  values (private.code_hash(old.code), old.id)
  on conflict do nothing;
  return new;
end;
$$;
revoke all on function private.remember_old_code() from public;

create trigger tickets_remember_old_code
after update of code on public.tickets
for each row when (old.code is distinct from new.code)
execute function private.remember_old_code();

-- ------------------------------------------------------------ Celulares de la puerta
create table public.door_devices (
  event_id     uuid not null references public.events (id) on delete cascade,
  device       uuid not null,
  user_id      uuid references public.profiles (id) on delete set null,
  tickets      integer not null default 0,
  pending      integer not null default 0,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (event_id, device)
);
comment on table public.door_devices is 'Celulares que validan en cada fecha: cuándo hablaron por última vez, cuántos QR tienen en su lista y cuántos ingresos les faltan mandar.';
create index door_devices_user_idx on public.door_devices (user_id);
alter table public.door_devices enable row level security;
create policy "door_devices: organizador lee" on public.door_devices
  for select to authenticated using ((select private.has_role('organizador'::public.app_role)));
revoke all on public.door_devices from anon, authenticated;
grant select on public.door_devices to authenticated;

-- ------------------------------------------------------------ Cuándo se gasta un QR
-- Desde 6 h antes de abrir hasta 4 h después de cerrar. Fuera de eso es una prueba.
create function private.door_window(_event_id uuid, out opens_at timestamptz, out closes_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select e.starts_at - interval '6 hours', coalesce(e.ends_at, e.starts_at + interval '10 hours') + interval '4 hours'
  from public.events e where e.id = _event_id
$$;
revoke all on function private.door_window(uuid) from public;

-- ------------------------------------------------------------ Validar
-- `_client_id`: identificador de la lectura (null: un celular con la versión anterior de la página).
-- `_offline`:   el celular ya lo dejó pasar con su lista; acá se registra. Nunca vuelve atrás.
-- `_at`:        hora real de la lectura sin conexión.
-- `_code_hash`: código (cifrado) del QR que se leyó sin conexión: si era uno viejo, no gasta la entrada.
create function private.door_check(
  _event_id uuid, _method public.scan_method, _value text,
  _client_id uuid, _device uuid, _offline boolean, _at timestamptz, _code_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _raw text := left(trim(coalesce(_value, '')), 300);
  _code text;
  _ticket public.tickets;
  _card public.nfc_cards;
  _pass uuid;
  _result public.scan_result := 'rechazado';
  _reason text;
  _person uuid;
  _holder text;
  _sector text;
  _kind text;
  _previous_at timestamptz;
  _other_event text;
  _scan_id bigint;
  _count integer;
  _new_attendance boolean;
  _points integer;
  _is_rrpp boolean := false;
  _season uuid;
  _rules public.points_rules;
  _when timestamptz := now();
  _response jsonb;
  _event_status public.event_status;
  _live boolean;
  _opens timestamptz;
  _closes timestamptz;
  _previous_by text;
  _previous_scan text;
  _prior record;
begin
  if _uid is null or not (private.has_role('acreditador') or private.has_role('organizador')) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select status into _event_status from public.events where id = _event_id;
  if not found then
    raise exception 'evento_inexistente';
  end if;
  select w.opens_at, w.closes_at into _opens, _closes from private.door_window(_event_id) w;
  if _offline then
    -- La hora del celular, sin dejar que un reloj mal puesto la saque de la noche. Se registra
    -- aunque llegue días después (un celular que se quedó sin batería): esa persona entró.
    _when := least(now(), _closes, greatest(coalesce(_at, now()), _opens));
    _live := now() >= _opens;
  else
    _live := now() between _opens and _closes;
  end if;

  -- Un reintento de la misma lectura espera a la primera y recibe la misma respuesta.
  if _client_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('lectura:' || _client_id::text, 0));
    select s.id, s.response, s.offline, s.result, s.reason into _prior from public.access_scans s where s.client_id = _client_id;
    if found and _offline and not _prior.offline and _prior.result = 'rechazado' and _prior.reason is distinct from 'deshecho' then
      -- La base lo había rechazado, pero esa respuesta nunca llegó y el celular lo dejó pasar con
      -- su lista: el rechazo queda en el historial y esta lectura se registra como lo que pasó.
      update public.access_scans set client_id = null where id = _prior.id;
    elsif _prior.id is not null then
      _response := _prior.response;
      select count(*) into _count from public.access_scans where event_id = _event_id and result = 'permitido';
      return coalesce(_response, '{}'::jsonb) || jsonb_build_object('count', _count, 'repeated', true);
    end if;
  end if;

  if _method in ('qr', 'manual') then
    -- Un QR de canje (premio) no es una entrada: lo resuelve deliver_reward.
    if _raw ~ '/canje/' or exists (select 1 from public.reward_redemptions where code = _raw) then
      select count(*) into _count from public.access_scans where event_id = _event_id and result = 'permitido';
      return jsonb_build_object('result', 'rechazado', 'reason', 'es_canje', 'count', _count);
    end if;

    if (_method = 'manual' or _offline) and _raw ~ '^ticket:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
      -- Elegido por nombre en la lista del celular (alguien que no puede mostrar el QR). Leído con
      -- la cámara no vale: cualquiera podría armar un QR con el número interno de una entrada.
      select * into _ticket from public.tickets where id = substr(_raw, 8)::uuid for update;
    else
      _code := regexp_replace(regexp_replace(_raw, '^.*/qr/', ''), '[?#/].*$', '');
      select * into _ticket from public.tickets where code = _code for update;
    end if;

    if _ticket.id is null then
      _reason := 'no_registrado';
      -- ¿Es el QR de alguien que ya pasó su entrada?
      select coalesce(t.holder_name, p.full_name) into _holder
      from private.ticket_old_codes o
      join public.tickets t on t.id = o.ticket_id
      left join public.profiles p on p.id = t.user_id
      where o.code_hash = private.code_hash(_code);
      if found then
        _reason := 'transferido';
      end if;
    else
      _person := _ticket.user_id;
      _kind := _ticket.kind::text;
      select coalesce(_ticket.holder_name, p.full_name) into _holder from public.profiles p where p.id = _ticket.user_id;
      _holder := coalesce(_holder, _ticket.holder_name);
      select name into _sector from public.ticket_types where id = _ticket.ticket_type_id;
      if _person is not null then
        -- De a una lectura por persona: su tarjeta y su pase leídos a la vez no entran los dos.
        perform pg_advisory_xact_lock(hashtextextended('persona:' || _event_id::text || ':' || _person::text, 0));
      end if;
      if _ticket.kind = 'rrpp' and _ticket.status = 'valido' then
        select s.created_at, left(s.client_id::text, 8) into _previous_at, _previous_scan
        from public.access_scans s
        where s.event_id = _event_id and s.user_id = _person and s.method = 'nfc' and s.result = 'permitido'
        order by s.created_at limit 1;
      end if;

      if _ticket.event_id <> _event_id then
        _previous_at := null;
        _reason := 'otro_evento';
        select name into _other_event from public.events where id = _ticket.event_id;
      elsif _event_status = 'cancelado' and not _offline then
        _previous_at := null;
        _reason := 'evento_cancelado';
      elsif _previous_at is not null and not _offline then
        -- El pase es para el RRPP: si ya entró con su tarjeta, no deja pasar a otra persona.
        _reason := 'ya_ingreso';
      elsif _previous_at is not null then
        -- Entró con la tarjeta y su pase pasó por un celular sin conexión: entraron dos.
        update public.tickets set status = 'usado', used_at = _when, used_by = _uid where id = _ticket.id and _live;
        _result := 'permitido';
        _reason := 'duplicado';
      elsif _ticket.status <> 'anulado' and _offline and _code_hash is not null and exists (
        select 1 from private.ticket_old_codes o where o.code_hash = _code_hash and o.ticket_id = _ticket.id
      ) then
        -- Entró con el QR de antes de pasar la entrada (el celular no se había enterado). La entrada
        -- es de la otra persona: si todavía no pasó, sigue valiendo.
        _result := 'permitido';
        _reason := 'qr_viejo';
        _previous_at := _ticket.used_at;
      elsif _ticket.status = 'valido' then
        if _live then
          update public.tickets set status = 'usado', used_at = _when, used_by = _uid where id = _ticket.id;
        end if;
        _result := 'permitido';
      elsif _offline then
        -- La persona ya pasó con la lista del celular, pero el QR ya se había usado (o anulado).
        _result := 'permitido';
        _reason := 'duplicado';
        _previous_at := _ticket.used_at;
      elsif _ticket.status = 'anulado' then
        _reason := 'anulado';
      else
        _reason := 'ya_usado';
        _previous_at := _ticket.used_at;
        -- Si esa lectura salió del mismo celular y nunca recibió la respuesta, sabe que es la misma persona.
        select left(s.client_id::text, 8) into _previous_scan from public.access_scans s
        where s.ticket_id = _ticket.id and s.result = 'permitido' and s.reason is null order by s.id desc limit 1;
      end if;
      if _previous_at is not null and _ticket.used_by is not null then
        select private.short_name(p.full_name) into _previous_by from public.profiles p where p.id = _ticket.used_by;
      end if;
    end if;

  else
    _code := upper(regexp_replace(_raw, '[^0-9A-Fa-f]', '', 'g'));
    if length(_code) < 8 or length(_code) % 2 = 1 then
      _reason := 'ilegible';
    else
      _code := rtrim(regexp_replace(_code, '(..)', '\1:', 'g'), ':');
      select * into _card from public.nfc_cards where uid = _code for update;
      _kind := 'tarjeta';

      if not found then
        _reason := 'no_registrada';
      elsif _card.status = 'bloqueada' then
        _reason := 'bloqueada';
        _person := _card.user_id;
      elsif _card.user_id is null then
        _reason := 'sin_asignar';
      else
        _person := _card.user_id;
        perform pg_advisory_xact_lock(hashtextextended('persona:' || _event_id::text || ':' || _person::text, 0));
        -- Una vez por noche: con la tarjeta o con su pase. Una entrada que compró para otra
        -- persona no cuenta (antes lo dejaba afuera si su invitado llegaba primero).
        select s.created_at, left(s.client_id::text, 8) into _previous_at, _previous_scan
        from public.access_scans s
        left join public.tickets t on t.id = s.ticket_id
        where s.event_id = _event_id and s.user_id = _person and s.result = 'permitido'
          and (s.method = 'nfc' or t.kind = 'rrpp')
        order by s.created_at limit 1;
        if _previous_at is not null then
          _reason := 'ya_ingreso';
        else
          _result := 'permitido';
          -- Su pase de esta fecha: si el celular lo dejó pasar con ese y todavía no lo mandó, se da cuenta.
          select t.id into _pass from public.tickets t
          where t.event_id = _event_id and t.user_id = _person and t.kind = 'rrpp' order by t.id limit 1;
        end if;
      end if;

      if _card.id is not null then
        update public.nfc_cards set last_tap_at = now() where id = _card.id;
        select full_name into _holder from public.profiles where id = _card.user_id;
        _sector := _card.label;
      end if;
    end if;
  end if;

  _is_rrpp := coalesce(_kind = 'rrpp', false)
    or (_person is not null and exists (select 1 from public.user_roles where user_id = _person and role = 'rrpp'));

  -- Una prueba (antes o después de la noche) contesta lo mismo, pero no anota ni gasta nada.
  if not _live then
    select count(*) into _count from public.access_scans where event_id = _event_id and result = 'permitido';
    return jsonb_build_object(
      'result', _result, 'reason', _reason, 'kind', _kind, 'holder', _holder, 'sector', _sector,
      'previous_at', _previous_at, 'previous_by', _previous_by, 'other_event', _other_event,
      'rrpp', _is_rrpp, 'ticket_id', _ticket.id, 'count', _count, 'test', true
    );
  end if;

  insert into public.access_scans (event_id, method, result, reason, ticket_id, card_id, user_id, raw_value, scanned_by, client_id, device, offline, created_at)
  values (_event_id, _method, _result, _reason, _ticket.id, _card.id, _person, _raw, _uid, _client_id, _device, _offline, _when)
  returning id into _scan_id;

  -- La primera entrada de la persona en la noche registra la asistencia (y sus puntos, por trigger).
  if _result = 'permitido' and _reason is null and _person is not null then
    insert into public.attendances (event_id, user_id, method, first_scan_id, created_at)
    values (_event_id, _person, _method, _scan_id, _when)
    on conflict do nothing
    returning true into _new_attendance;
  end if;

  -- Puntos por QR (nunca frenan la entrada).
  if _result = 'permitido' and _reason is null and _ticket.id is not null then
    begin
      _season := private.event_season(_event_id);
      select * into _rules from public.points_rules where id;
      if _season is not null then
        -- Otro QR de la misma cuenta que entra la misma noche (entradas compartidas).
        if _person is not null and _new_attendance is null and coalesce(_rules.qr_extra, 0) > 0 then
          insert into public.points_ledger (user_id, season_id, points, reason, event_id, ticket_id, note, created_by)
          values (_person, _season, _rules.qr_extra, 'qr_extra', _event_id, _ticket.id, 'Entró otro QR de tu cuenta', null)
          on conflict (ticket_id) where reason = 'qr_extra' do nothing;
        end if;
        -- Al RRPP, por su invitado que entró.
        if _ticket.kind = 'invitacion' and _ticket.rrpp_id is not null
           and _ticket.rrpp_id is distinct from _person and coalesce(_rules.invitado_rrpp, 0) > 0 then
          insert into public.points_ledger (user_id, season_id, points, reason, event_id, ticket_id, note, created_by)
          values (_ticket.rrpp_id, _season, _rules.invitado_rrpp, 'invitado_rrpp', _event_id, _ticket.id,
                  left('Entró ' || coalesce(nullif(_holder, ''), 'tu invitado'), 200), null)
          on conflict (ticket_id) where reason = 'invitado_rrpp' do nothing;
        end if;
      end if;
    exception when others then
      raise warning 'door_check puntos (%): %', _ticket.id, sqlerrm;
    end;
  end if;

  -- Puntos que sumó la persona con esta entrada.
  if _result = 'permitido' and _reason is null and _person is not null then
    select nullif(coalesce(sum(points), 0), 0)::integer into _points
    from public.points_ledger
    where user_id = _person and created_at = now()
      and reason in ('asistencia', 'racha', 'asistencia_perfecta', 'qr_extra');
  end if;

  _response := jsonb_build_object(
    'result', _result,
    'reason', _reason,
    'kind', _kind,
    'holder', _holder,
    'sector', _sector,
    'previous_at', _previous_at,
    'previous_by', _previous_by,
    'previous_scan', _previous_scan,
    'other_event', _other_event,
    'points', _points,
    'rrpp', _is_rrpp,
    'ticket_id', _ticket.id,
    'pass', _pass
  );
  if _client_id is not null then
    update public.access_scans set response = _response where id = _scan_id;
  end if;

  select count(*) into _count from public.access_scans where event_id = _event_id and result = 'permitido';
  return _response || jsonb_build_object('count', _count);
end;
$$;
revoke all on function private.door_check(uuid, public.scan_method, text, uuid, uuid, boolean, timestamptz, text) from public;

-- La versión anterior de la página (un celular que la dejó abierta) sigue andando igual.
create or replace function public.validate_access(_event_id uuid, _method public.scan_method, _value text)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.door_check(_event_id, _method, _value, null, null, false, null, null)
$$;

create function public.door_scan(
  _event_id uuid, _method public.scan_method, _value text,
  _client_id uuid, _device uuid default null, _offline boolean default false, _at timestamptz default null, _code_hash text default null
)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select private.door_check(_event_id, _method, _value, _client_id, _device, coalesce(_offline, false), _at, _code_hash)
$$;
comment on function public.door_scan is 'Valida un ingreso. Repetir la llamada con el mismo _client_id devuelve la misma respuesta. Solo acreditador u organizador.';
revoke all on function public.door_scan(uuid, public.scan_method, text, uuid, uuid, boolean, timestamptz, text) from public, anon;
grant execute on function public.door_scan(uuid, public.scan_method, text, uuid, uuid, boolean, timestamptz, text) to authenticated;

-- ------------------------------------------------------------ Deshacer un ingreso marcado por error
-- El mismo celular, dentro de los 10 minutos y una sola vez por entrada, o un organizador en
-- cualquier momento. Queda anotado quién y cuándo, y el organizador lo ve en el resumen.
create function public.door_undo(_client_id uuid, _device uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _scan public.access_scans;
  _ticket public.tickets;
  _other public.access_scans;
  _left public.ticket_status := 'valido';
  _person uuid;
  _count integer;
begin
  if _uid is null or not (private.has_role('acreditador') or private.has_role('organizador')) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  -- Mismo orden que al validar y al devolver una compra: la lectura (por si todavía se está
  -- guardando), la compra, la entrada y la persona. Así no se traban entre sí.
  perform pg_advisory_xact_lock(hashtextextended('lectura:' || _client_id::text, 0));
  select * into _scan from public.access_scans where client_id = _client_id;
  if not found or _scan.ticket_id is null then
    raise exception 'lectura_inexistente';
  end if;
  perform 1 from public.orders where id = (select order_id from public.tickets where id = _scan.ticket_id) for share;
  select * into _ticket from public.tickets where id = _scan.ticket_id for update;
  select * into _scan from public.access_scans where client_id = _client_id;
  if _scan.reason = 'deshecho' then
    return jsonb_build_object('undone', true, 'ticket', _ticket.status);
  end if;
  if _scan.result <> 'permitido' or _scan.reason is not null or _ticket.status <> 'usado' then
    raise exception 'no_se_puede_deshacer';
  end if;
  if not private.has_role('organizador') then
    if _device is null or _scan.device is distinct from _device or _scan.scanned_by is distinct from _uid
       or _scan.created_at <= now() - interval '10 minutes' then
      raise exception 'fuera_de_plazo';
    end if;
    -- Leer y deshacer una y otra vez el mismo QR haría pasar gente sin que se note.
    if exists (select 1 from public.access_scans s where s.ticket_id = _ticket.id and s.reason = 'deshecho') then
      raise exception 'ya_se_deshizo';
    end if;
  end if;

  update public.access_scans
  set result = 'rechazado', reason = 'deshecho', response = jsonb_build_object('result', 'rechazado', 'reason', 'deshecho'),
      undone_by = _uid, undone_at = now()
  where id = _scan.id;

  -- ¿Alguien más entró con este mismo QR por un celular sin conexión? Entonces el ingreso es suyo:
  -- la entrada sigue usada, y deja de figurar como repetida.
  select * into _other from public.access_scans s
  where s.ticket_id = _ticket.id and s.result = 'permitido' and s.reason = 'duplicado'
  order by s.created_at limit 1;
  if found then
    _left := 'usado';
    update public.tickets set used_at = _other.created_at, used_by = _other.scanned_by where id = _ticket.id;
    update public.access_scans set reason = null, response = response || jsonb_build_object('reason', null, 'previous_at', null) where id = _other.id;
  else
    -- Si mientras tanto se devolvió la plata, la entrada no puede volver a valer.
    if exists (select 1 from public.orders o where o.id = _ticket.order_id and o.status = 'reembolsado') then
      _left := 'anulado';
    end if;
    update public.tickets set status = _left, used_at = null, used_by = null where id = _ticket.id;
    delete from public.points_ledger where ticket_id = _ticket.id and reason in ('invitado_rrpp', 'qr_extra');
  end if;

  -- La asistencia y sus puntos quedan solo si la persona entró con otro QR. Si vuelve a pasar, se dan de nuevo.
  -- (entró sin cuenta y la creó después: la lectura no dice de quién es, la entrada sí)
  _person := coalesce(_scan.user_id, _ticket.user_id);
  if _person is not null then
    perform pg_advisory_xact_lock(hashtextextended('persona:' || _scan.event_id::text || ':' || _person::text, 0));
    select s.* into _other from public.access_scans s
    left join public.tickets t on t.id = s.ticket_id
    where s.event_id = _scan.event_id and coalesce(s.user_id, t.user_id) = _person and s.result = 'permitido' and s.reason is null
    order by s.id limit 1;
    if found then
      update public.attendances set first_scan_id = _other.id
      where event_id = _scan.event_id and user_id = _person and first_scan_id = _scan.id;
      if found then
        -- Ese otro QR pasa a ser su entrada de la noche: ya no es uno extra.
        delete from public.points_ledger where ticket_id = _other.ticket_id and reason = 'qr_extra';
      end if;
    else
      delete from public.attendances where event_id = _scan.event_id and user_id = _person;
      delete from public.points_ledger
      where event_id = _scan.event_id and user_id = _person and reason in ('asistencia', 'racha', 'asistencia_perfecta');
    end if;
  end if;

  select count(*) into _count from public.access_scans where event_id = _scan.event_id and result = 'permitido';
  return jsonb_build_object('undone', true, 'ticket', _left, 'count', _count);
end;
$$;
revoke all on function public.door_undo(uuid, uuid) from public, anon;
grant execute on function public.door_undo(uuid, uuid) to authenticated;

-- ------------------------------------------------------------ Buscar por mail, número de compra o nombre
-- Devuelve el identificador de la entrada y no el código del QR: con esto no se arma un QR.
create function public.door_search(_event_id uuid, _query text)
returns table (id uuid, holder text, sector text, status public.ticket_status, kind public.ticket_kind, used_at timestamptz, issuer text, order_position integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _raw text := btrim(coalesce(_query, ''));
  _words text[];
begin
  if not (private.has_role('acreditador') or private.has_role('organizador')) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if char_length(_raw) < 2 then
    return;
  end if;
  -- Cada palabra, en cualquier orden ("pérez martín" encuentra a "Martín Pérez"), con los comodines de LIKE escapados.
  select array_agg('%' || replace(replace(replace(w, '\', '\\'), '%', '\%'), '_', '\_') || '%') into _words
  from unnest(regexp_split_to_array(private.fold(_raw), '\s+')) w where w <> '';
  return query
    select t.id, coalesce(t.holder_name, p.full_name), tt.name, t.status, t.kind, t.used_at,
           case when i.id is null then null else private.short_name(i.full_name) end, t.order_position::integer
    from public.tickets t
    left join public.profiles p on p.id = t.user_id
    left join public.ticket_types tt on tt.id = t.ticket_type_id
    left join public.profiles i on i.id = t.issued_by
    left join public.orders o on o.id = t.order_id
    left join public.profiles b on b.id = o.user_id
    where t.event_id = _event_id
      and (
        private.fold(coalesce(t.holder_name, p.full_name)) like all (_words)
        or (position('@' in _raw) > 0 and (lower(coalesce(t.holder_email, p.email)) = lower(_raw) or lower(b.email) = lower(_raw)))
        or o.number = upper(_raw)
      )
    order by (t.status = 'valido') desc, coalesce(t.holder_name, p.full_name), t.order_position
    limit 31;
end;
$$;
revoke all on function public.door_search(uuid, text) from public, anon;
grant execute on function public.door_search(uuid, text) to authenticated;

-- La búsqueda de la versión anterior de la página devolvía el código de cada QR: con eso se podía
-- armar el QR de otra persona. Sigue andando (un celular puede tener esa página abierta), pero
-- devuelve el identificador, que solo sirve para dar ingreso desde la puerta.
create or replace function public.search_door_guests(_event_id uuid, _query text)
returns table (code text, holder text, sector text, status public.ticket_status, kind public.ticket_kind, used_at timestamptz, issuer text)
language sql
stable
security definer
set search_path = ''
as $$
  select 'ticket:' || g.id::text, g.holder, g.sector, g.status, g.kind, g.used_at, g.issuer
  from public.door_search(_event_id, _query) g
  limit 20
$$;

-- ------------------------------------------------------------ Lista para el celular
-- Sin `_since` baja todo; con `_since`, lo que cambió (con 20 s de margen: una compra que se
-- estaba guardando justo en ese momento no se puede perder). Cada QR va como arreglo para que
-- mil entren en pocos KB: [id, código cifrado, nombre, sector, tipo, estado, usado a las, rrpp, de quién, número dentro de la compra, códigos viejos, lectura que lo usó].
create function public.door_sync(_event_id uuid, _since timestamptz default null, _device uuid default null, _tickets integer default 0, _pending integer default 0)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _event public.events;
  _rows jsonb;
begin
  if _uid is null or not (private.has_role('acreditador') or private.has_role('organizador')) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select * into _event from public.events where id = _event_id;
  if not found then
    raise exception 'evento_inexistente';
  end if;

  if _device is not null then
    insert into public.door_devices (event_id, device, user_id, tickets, pending)
    values (_event_id, _device, _uid, greatest(coalesce(_tickets, 0), 0), greatest(coalesce(_pending, 0), 0))
    on conflict (event_id, device) do update
    set user_id = excluded.user_id, tickets = excluded.tickets, pending = excluded.pending, last_seen_at = now();
  end if;

  select jsonb_agg(jsonb_build_array(
           t.id,
           private.code_hash(t.code),
           coalesce(t.holder_name, p.full_name),
           tt.name,
           t.kind,
           t.status,
           t.used_at,
           t.kind = 'rrpp' or exists (select 1 from public.user_roles r where r.user_id = t.user_id and r.role = 'rrpp'),
           case when i.id is null then null else private.short_name(i.full_name) end,
           t.order_position,
           (select jsonb_agg(o.code_hash) from private.ticket_old_codes o where o.ticket_id = t.id),
           -- Así un celular que no recibió la respuesta reconoce que el ingreso fue el suyo.
           case when t.status = 'usado' then (
             select left(s.client_id::text, 8) from public.access_scans s
             where s.ticket_id = t.id and s.result = 'permitido' and s.reason is null order by s.id desc limit 1
           ) end
         ))
  into _rows
  from public.tickets t
  left join public.profiles p on p.id = t.user_id
  left join public.ticket_types tt on tt.id = t.ticket_type_id
  left join public.profiles i on i.id = t.issued_by
  where t.event_id = _event_id
    and (_since is null or t.updated_at >= _since - interval '20 seconds');

  return jsonb_build_object(
    'now', clock_timestamp(),
    'cursor', now(),
    'full', _since is null,
    'status', _event.status,
    'opens_at', (select w.opens_at from private.door_window(_event_id) w),
    'closes_at', (select w.closes_at from private.door_window(_event_id) w),
    'total', (select count(*) from public.tickets where event_id = _event_id),
    'count', (select count(*) from public.access_scans where event_id = _event_id and result = 'permitido'),
    'tickets', coalesce(_rows, '[]'::jsonb)
  );
end;
$$;
comment on function public.door_sync is 'Lista de QR de una fecha para validar sin conexión (códigos cifrados en un solo sentido, sin mails ni teléfonos). Solo acreditador u organizador.';
revoke all on function public.door_sync(uuid, timestamptz, uuid, integer, integer) from public, anon;
grant execute on function public.door_sync(uuid, timestamptz, uuid, integer, integer) to authenticated;

-- ------------------------------------------------------------ Para el resumen del organizador
create function public.door_report(_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_role('organizador'::public.app_role) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'devices', coalesce((
      select jsonb_agg(jsonb_build_object(
               'device', d.device,
               'name', coalesce(nullif(p.full_name, ''), p.email, 'Sin nombre'),
               'last_seen_at', d.last_seen_at,
               'tickets', d.tickets,
               'pending', d.pending,
               'entries', (select count(*) from public.access_scans s where s.event_id = _event_id and s.device = d.device and s.result = 'permitido')
             ) order by p.full_name, d.first_seen_at)
      from public.door_devices d
      left join public.profiles p on p.id = d.user_id
      where d.event_id = _event_id
    ), '[]'::jsonb),
    'duplicates', coalesce((
      select jsonb_agg(jsonb_build_object(
               'holder', coalesce(t.holder_name, h.full_name),
               'sector', tt.name,
               'at', s.created_at,
               'previous_at', case when s.reason = 'duplicado' then coalesce((s.response->>'previous_at')::timestamptz, t.used_at) end,
               'void', t.status = 'anulado',
               'old', s.reason = 'qr_viejo'
             ) order by s.created_at desc)
      from public.access_scans s
      left join public.tickets t on t.id = s.ticket_id
      left join public.profiles h on h.id = t.user_id
      left join public.ticket_types tt on tt.id = t.ticket_type_id
      where s.event_id = _event_id and s.reason in ('duplicado', 'qr_viejo')
    ), '[]'::jsonb),
    'undone', coalesce((
      select jsonb_agg(jsonb_build_object(
               'holder', coalesce(t.holder_name, h.full_name),
               'at', s.created_at,
               'undone_at', s.undone_at,
               'by', coalesce(nullif(u.full_name, ''), u.email)
             ) order by s.undone_at desc nulls last)
      from public.access_scans s
      left join public.tickets t on t.id = s.ticket_id
      left join public.profiles h on h.id = t.user_id
      left join public.profiles u on u.id = s.undone_by
      where s.event_id = _event_id and s.reason = 'deshecho'
    ), '[]'::jsonb)
  );
end;
$$;
revoke all on function public.door_report(uuid) from public, anon;
grant execute on function public.door_report(uuid) to authenticated;
