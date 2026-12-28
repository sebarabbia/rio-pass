-- QR de los RRPP, después de la auditoría:
-- - En la puerta, uno que no transfirió (mandó una captura) no le suma la asistencia ni la racha al RRPP:
--   cuenta como un invitado suyo que entró.
-- - Cuando se los entregan, le llega un mail con el suyo.
-- - Si se anula uno ya transferido, se le avisa a quien lo tenía.

alter table public.email_outbox drop constraint email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check
  check (kind in ('compra', 'devolucion', 'pasada', 'anulada', 'invitacion', 'entrega'));

-- El QR propio se crea al entregarle los suyos: ahí sale el aviso (la prueba la saltea skip_test_mail).
create function private.rrpp_delivery_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    insert into public.email_outbox (kind, ticket_id, to_email, dedupe_key, requested_by)
    values ('entrega', new.id, new.holder_email, 'entrega:' || new.id, new.issued_by)
    on conflict (dedupe_key) do nothing;
  exception when others then
    raise warning 'rrpp_delivery_email (%): %', new.id, sqlerrm; -- nunca frena la entrega
  end;
  return null;
end;
$$;
revoke execute on function private.rrpp_delivery_email() from public, anon, authenticated;

create trigger tickets_rrpp_delivery_email
after insert on public.tickets
for each row
when (new.kind = 'rrpp' and new.status = 'valido' and new.holder_email is not null)
execute function private.rrpp_delivery_email();

-- Los avisos de QR sin cargo comparten el tope de 350 por día.
CREATE OR REPLACE FUNCTION public.claim_emails(_limit integer DEFAULT 5)
 RETURNS SETOF email_outbox
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- Tope: una fila que se corta siempre (sin llegar a avisar el error) no se reintenta para siempre.
  update public.email_outbox
  set status = 'error', last_error = coalesce(last_error, 'demasiados intentos')
  where status = 'enviando' and next_attempt_at <= now() and attempts >= 10;

  -- El plazo de 5 minutos hace de seguro: si la función se corta, otro intento la retoma.
  update public.email_outbox o
  set status = 'enviando', attempts = o.attempts + 1, next_attempt_at = now() + interval '5 minutes'
  where o.id in (
    select id from public.email_outbox
    where status in ('pendiente', 'enviando') and next_attempt_at <= now()
      and (not (kind in ('invitacion', 'entrega') or (kind in ('pasada', 'anulada') and order_id is null)) or (
        select count(*) from public.email_outbox s
        where (s.kind in ('invitacion', 'entrega') or (s.kind in ('pasada', 'anulada') and s.order_id is null)) and s.sent_at > now() - interval '24 hours'
      ) < 350)
    order by (kind in ('invitacion', 'entrega') or (kind in ('pasada', 'anulada') and order_id is null)), next_attempt_at
    limit least(greatest(_limit, 1), 20)
    for update skip locked
  )
  returning o.*;
$function$;

CREATE OR REPLACE FUNCTION public.void_ticket(_ticket_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  _ticket public.tickets;
begin
  -- El candado de la fecha va primero, en el mismo orden que al entregar.
  perform pg_advisory_xact_lock(hashtextextended('emitir:' || t.event_id::text, 0)) from public.tickets t where t.id = _ticket_id;
  select * into _ticket from public.tickets where id = _ticket_id for update;
  if not found then
    raise exception 'qr_inexistente';
  end if;
  if not (
    private.has_role('organizador')
    or (private.has_role('rrpp') and _ticket.issued_by = auth.uid() and _ticket.kind = 'invitacion')
  ) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if _ticket.status <> 'valido' then
    raise exception 'qr_no_anulable';
  end if;
  update public.tickets set status = 'anulado' where id = _ticket_id;
  -- A quien se lo habían transferido se le avisa: si no, se entera en la puerta.
  if _ticket.kind = 'invitacion' and _ticket.transferred_at is not null and _ticket.holder_email is not null then
    insert into public.email_outbox (kind, ticket_id, to_email, dedupe_key, requested_by)
    values ('anulada', _ticket.id, _ticket.holder_email, 'anulada:' || _ticket.id, auth.uid())
    on conflict (dedupe_key) do nothing;
  end if;
  if _ticket.rrpp_id = auth.uid() and exists (
    select 1 from public.rrpp_event_access a where a.event_id = _ticket.event_id and a.rrpp_id = _ticket.rrpp_id and a.enabled
  ) then
    perform private.add_rrpp_qrs(_ticket.event_id, _ticket.rrpp_id, 1);
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION private.door_check(_event_id uuid, _method scan_method, _value text, _client_id uuid, _device uuid, _offline boolean, _at timestamp with time zone, _code_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  perform private.check_world(_event_id);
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
      -- Uno que el RRPP no transfirió lo usa un invitado: entra, pero no es la asistencia del RRPP.
      _person := case when private.is_spare_qr(_ticket) then null else _ticket.user_id end;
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
    or (_person is not null and not coalesce(private.is_spare_qr(_ticket), false) and exists (select 1 from public.user_roles where user_id = _person and role = 'rrpp'));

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
$function$;

CREATE OR REPLACE FUNCTION public.door_undo(_client_id uuid, _device uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  perform private.check_world(_scan.event_id);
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
  -- (uno que el RRPP no transfirió no es de nadie: no le toca la asistencia al RRPP)
  _person := case when private.is_spare_qr(_ticket) then null else coalesce(_scan.user_id, _ticket.user_id) end;
  if _person is not null then
    perform pg_advisory_xact_lock(hashtextextended('persona:' || _scan.event_id::text || ':' || _person::text, 0));
    select s.* into _other from public.access_scans s
    left join public.tickets t on t.id = s.ticket_id
    where s.event_id = _scan.event_id and coalesce(s.user_id, t.user_id) = _person
      and not coalesce(private.is_spare_qr(t), false) and s.result = 'permitido' and s.reason is null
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
$function$;
