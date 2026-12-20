-- =====================================================================
-- RIO REWARDS
-- Reglas de puntos editables, catálogo de premios con foto, canjes con QR,
-- ranking único (sin ligas) con nombre completo, entrada libre canjeada,
-- descuento al comprar y caja sorpresa.
-- =====================================================================

-- ---------------------------------------------------------------- Helpers

-- Temporada vigente: la marcada como actual; si no hay, la que incluye hoy; si no, la última.
create or replace function private.current_season()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.id from public.seasons s where s.is_current order by s.starts_on desc limit 1),
    (select s.id from public.seasons s
      where (now() at time zone 'America/Argentina/Buenos_Aires')::date between s.starts_on and s.ends_on
      order by s.starts_on desc limit 1),
    (select s.id from public.seasons s order by s.starts_on desc limit 1)
  )
$$;

-- Personal de Rio: no compite en el ranking.
create or replace function private.is_staff(_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles r
    where r.user_id = _user and r.role in ('organizador', 'acreditador', 'barra')
  )
$$;

-- Puntos disponibles para canjear (todo lo ganado menos lo canjeado; no vencen).
create or replace function private.points_balance(_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(l.points), 0)::integer from public.points_ledger l where l.user_id = _user
$$;

-- ¿Ahora estamos dentro de la franja? Hora de Argentina; soporta franjas que cruzan la medianoche.
create or replace function private.in_window(_start time, _end time)
returns boolean
language sql
stable
set search_path = ''
as $$
  select _start is null or _end is null or (
    case when _start <= _end
      then (now() at time zone 'America/Argentina/Buenos_Aires')::time >= _start
       and (now() at time zone 'America/Argentina/Buenos_Aires')::time < _end
      else (now() at time zone 'America/Argentina/Buenos_Aires')::time >= _start
        or (now() at time zone 'America/Argentina/Buenos_Aires')::time < _end
    end
  )
$$;

-- ¿La fecha está ocurriendo ahora? (publicada, desde 1 h antes hasta 1 h después del cierre)
create or replace function private.event_live(_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.events e
    where e.id = _event_id and e.status = 'publicado'
      and now() >= e.starts_at - interval '1 hour'
      and now() < coalesce(e.ends_at, e.starts_at + interval '10 hours') + interval '1 hour'
  )
$$;

-- La fecha que está ocurriendo ahora, si hay una.
create or replace function private.live_event_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select e.id from public.events e
  where e.status = 'publicado'
    and now() >= e.starts_at - interval '1 hour'
    and now() < coalesce(e.ends_at, e.starts_at + interval '10 hours') + interval '1 hour'
  order by e.starts_at desc
  limit 1
$$;

-- QR sin cargo que quedan para la fecha. Las invitaciones de RRPP (con sus pases) y las
-- entradas canjeadas con puntos comparten el mismo tope (rrpp_total_cap, 1000 por defecto).
-- NULL = sin tope.
create or replace function private.free_qr_left(_event_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when e.rrpp_total_cap is null then null
    else greatest(e.rrpp_total_cap - (
      select count(*) from public.tickets t
      where t.event_id = e.id and t.status <> 'anulado' and (t.rrpp_id is not null or t.kind = 'premio')
    )::integer, 0) end
  from public.events e
  where e.id = _event_id
$$;

revoke all on function private.current_season() from public;
revoke all on function private.is_staff(uuid) from public;
revoke all on function private.points_balance(uuid) from public;
revoke all on function private.in_window(time, time) from public;
revoke all on function private.event_live(uuid) from public;
revoke all on function private.live_event_id() from public;
revoke all on function private.free_qr_left(uuid) from public;

-- ---------------------------------------------------------------- Reglas

create table public.points_rules (
  id boolean primary key default true check (id),
  registro integer not null default 5 check (registro between 0 and 1000),
  compra integer not null default 20 check (compra between 0 and 1000),
  asistencia integer not null default 5 check (asistencia between 0 and 1000),
  racha_2 integer not null default 10 check (racha_2 between 0 and 1000),
  racha_3 integer not null default 20 check (racha_3 between 0 and 1000),
  racha_4 integer not null default 30 check (racha_4 between 0 and 1000),
  racha_5 integer not null default 40 check (racha_5 between 0 and 1000),
  asistencia_perfecta integer not null default 100 check (asistencia_perfecta between 0 and 5000),
  qr_extra integer not null default 2 check (qr_extra between 0 and 1000),
  invitado_rrpp integer not null default 2 check (invitado_rrpp between 0 and 1000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
comment on table public.points_rules is 'RIO REWARDS: cuántos puntos suma cada acción. Una sola fila.';
comment on column public.points_rules.racha_5 is 'Cinco fechas seguidas o más.';
comment on column public.points_rules.qr_extra is 'Cada QR extra de la misma cuenta que entra la misma noche (entradas compartidas por captura).';
comment on column public.points_rules.invitado_rrpp is 'Al RRPP, por cada invitado suyo que entra.';

insert into public.points_rules default values;

create or replace function private.touch_points_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.id := true;
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;
create trigger points_rules_touch before update on public.points_rules
for each row execute function private.touch_points_rules();

alter table public.points_rules enable row level security;
create policy "points_rules: lectura pública" on public.points_rules
  for select to anon, authenticated using (true);
create policy "points_rules: organizador edita" on public.points_rules
  for update to authenticated
  using ((select private.has_role('organizador'::public.app_role)))
  with check ((select private.has_role('organizador'::public.app_role)));
revoke all on public.points_rules from anon, authenticated;
grant select on public.points_rules to anon, authenticated;
grant update (registro, compra, asistencia, racha_2, racha_3, racha_4, racha_5, asistencia_perfecta, qr_extra, invitado_rrpp)
  on public.points_rules to authenticated;

-- ---------------------------------------------------------------- Catálogo de premios

create table public.rewards (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 60),
  description text not null default '' check (char_length(description) <= 200),
  photo_path text check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$'),
  points integer not null check (points between 1 and 100000),
  kind public.reward_kind not null default 'retiro',
  window_start time,
  window_end time,
  discount_percent smallint check (discount_percent is null or discount_percent between 5 and 90),
  caja_weight integer not null default 0 check (caja_weight between 0 and 1000),
  stock integer check (stock is null or stock >= 0),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rewards_franja_completa check ((window_start is null) = (window_end is null)),
  constraint rewards_franja_solo_retiro check (kind = 'retiro' or window_start is null),
  constraint rewards_descuento_con_porcentaje check ((kind = 'descuento') = (discount_percent is not null)),
  constraint rewards_caja_no_se_sortea check (kind <> 'caja' or caja_weight = 0)
);
comment on table public.rewards is 'RIO REWARDS: premios que se canjean con puntos.';
comment on column public.rewards.kind is 'retiro: se retira en la puerta con QR · entrada: entrada libre para una fecha · descuento: % en una entrada al comprar · caja: sorteo entre los demás premios.';
comment on column public.rewards.window_start is 'Franja (hora de Argentina) en la que se canjea y se retira. Solo para premios de retiro.';
comment on column public.rewards.caja_weight is 'Peso dentro de la caja sorpresa (0 = no sale en la caja).';
comment on column public.rewards.stock is 'Unidades que quedan (NULL = sin límite).';

create trigger rewards_set_updated_at before update on public.rewards
for each row execute function private.set_updated_at();

alter table public.rewards enable row level security;
create policy "rewards: activos públicos u organizador" on public.rewards
  for select to anon, authenticated
  using (is_active or (select private.has_role('organizador'::public.app_role)));
create policy "rewards: organizador crea" on public.rewards
  for insert to authenticated
  with check ((select private.has_role('organizador'::public.app_role)));
create policy "rewards: organizador edita" on public.rewards
  for update to authenticated
  using ((select private.has_role('organizador'::public.app_role)))
  with check ((select private.has_role('organizador'::public.app_role)));
create policy "rewards: organizador borra" on public.rewards
  for delete to authenticated
  using ((select private.has_role('organizador'::public.app_role)));
revoke all on public.rewards from anon, authenticated;
grant select on public.rewards to anon, authenticated;
grant insert, update, delete on public.rewards to authenticated;

-- Pesos de la caja: valor esperado ≈ 76 puntos por caja de 100 (le conviene a Rio).
insert into public.rewards (name, description, points, kind, window_start, window_end, discount_percent, caja_weight, sort_order) values
  ('Descuento virtual', '20% de descuento en una entrada de tu próxima compra.', 35, 'descuento', null, null, 20, 45, 10),
  ('Entrada libre', 'Una entrada sin cargo para la fecha que elijas.', 80, 'entrada', null, null, null, 25, 20),
  ('Caja sorpresa', 'Abrila y te toca uno de los premios del catálogo.', 100, 'caja', null, null, null, 0, 30),
  ('Cerveza Miller', 'Mostrá el QR en la puerta y te damos el ticket para la barra.', 120, 'retiro', '02:00', '04:00', null, 20, 40),
  ('Abanico RIO', 'Merch oficial de Rio. Se retira en la puerta.', 150, 'retiro', '02:00', '04:00', null, 7, 50),
  ('Gorro de RIO', 'Merch oficial de Rio. Se retira en la puerta.', 200, 'retiro', '02:00', '04:00', null, 3, 60);

-- ---------------------------------------------------------------- Canjes

create table public.reward_redemptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  reward_id uuid references public.rewards (id) on delete set null,
  kind public.reward_kind not null,
  name text not null,
  points integer not null default 0 check (points >= 0),
  discount_percent smallint check (discount_percent is null or discount_percent between 5 and 90),
  code text not null unique default private.random_token(16),
  status public.redemption_status not null default 'pendiente',
  parent_id uuid references public.reward_redemptions (id) on delete set null,
  event_id uuid references public.events (id) on delete set null,
  ticket_id uuid references public.tickets (id) on delete set null,
  order_id uuid references public.orders (id) on delete set null,
  delivered_at timestamptz,
  delivered_by uuid references public.profiles (id) on delete set null,
  used_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
comment on table public.reward_redemptions is 'RIO REWARDS: cada canje. name/kind/points son una copia del premio al momento de canjear.';
comment on column public.reward_redemptions.code is 'Lo que lleva el QR del canje (/canje/<code>). Se presenta en la puerta.';
comment on column public.reward_redemptions.parent_id is 'Si salió de una caja sorpresa, la caja.';
comment on column public.reward_redemptions.points is 'Puntos que costó (0 si salió de una caja).';

create index reward_redemptions_user_idx on public.reward_redemptions (user_id, created_at desc);
create index reward_redemptions_reward_idx on public.reward_redemptions (reward_id);
create index reward_redemptions_parent_idx on public.reward_redemptions (parent_id);
create index reward_redemptions_event_idx on public.reward_redemptions (event_id);
create index reward_redemptions_ticket_idx on public.reward_redemptions (ticket_id);
create index reward_redemptions_order_idx on public.reward_redemptions (order_id);
create index reward_redemptions_delivered_by_idx on public.reward_redemptions (delivered_by);
create index reward_redemptions_cancelled_by_idx on public.reward_redemptions (cancelled_by);

alter table public.reward_redemptions enable row level security;
create policy "reward_redemptions: propios u organizador" on public.reward_redemptions
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.has_role('organizador'::public.app_role)));
revoke all on public.reward_redemptions from anon, authenticated;
grant select on public.reward_redemptions to authenticated;

-- ---------------------------------------------------------------- Movimientos de puntos

alter table public.points_ledger
  add column ticket_id uuid references public.tickets (id) on delete set null,
  add column redemption_id uuid references public.reward_redemptions (id) on delete set null;
create index points_ledger_ticket_id_idx on public.points_ledger (ticket_id);
create index points_ledger_redemption_id_idx on public.points_ledger (redemption_id);

-- Cada regla se aplica una sola vez (los webhooks y la puerta pueden repetir llamadas).
create unique index points_ledger_one_registro on public.points_ledger (user_id) where reason = 'registro';
create unique index points_ledger_one_racha_per_event on public.points_ledger (user_id, event_id) where reason = 'racha';
create unique index points_ledger_one_perfecta_per_season on public.points_ledger (user_id, season_id) where reason = 'asistencia_perfecta';
create unique index points_ledger_compra_per_ticket on public.points_ledger (ticket_id) where reason = 'compra';
create unique index points_ledger_devolucion_per_ticket on public.points_ledger (ticket_id) where reason = 'devolucion';
create unique index points_ledger_qr_extra_per_ticket on public.points_ledger (ticket_id) where reason = 'qr_extra';
create unique index points_ledger_invitado_per_ticket on public.points_ledger (ticket_id) where reason = 'invitado_rrpp';
create unique index points_ledger_canje_per_redemption on public.points_ledger (redemption_id) where reason = 'canje';
create unique index points_ledger_canje_devolucion_per_redemption on public.points_ledger (redemption_id) where reason = 'canje_devolucion';

-- ---------------------------------------------------------------- Asistencia, rachas y asistencia perfecta

-- Racha: fechas seguidas de la temporada (publicadas, ordenadas por día). Se recalcula entera
-- para cubrir asistencias que se cargan tarde (cuentas que se crean después de entrar).
-- Asistencia perfecta: todas las fechas publicadas de la temporada ya pasaron (o están ocurriendo)
-- y la persona fue a todas (mínimo 2 fechas).
create or replace function private.award_streaks(_user uuid, _season uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _rules public.points_rules;
  _ev record;
  _run integer := 0;
  _pts integer;
  _dates integer := 0;
  _attended integer := 0;
  _future boolean := false;
  _last uuid;
begin
  select * into _rules from public.points_rules where id;
  for _ev in
    select e.id, e.starts_at,
           exists (select 1 from public.attendances a where a.event_id = e.id and a.user_id = _user) as went
    from public.events e
    where e.status = 'publicado' and private.event_season(e.id) = _season
    order by e.starts_at, e.id
  loop
    if _ev.starts_at > now() and not _ev.went then
      _future := true;
      continue;
    end if;
    _dates := _dates + 1;
    _last := _ev.id;
    if _ev.went then
      _run := _run + 1;
      _attended := _attended + 1;
      if _run >= 2 then
        _pts := case _run when 2 then _rules.racha_2 when 3 then _rules.racha_3 when 4 then _rules.racha_4 else _rules.racha_5 end;
        if coalesce(_pts, 0) > 0 then
          insert into public.points_ledger (user_id, season_id, points, reason, event_id, note, created_by)
          values (_user, _season, _pts, 'racha', _ev.id, _run || ' fechas seguidas', null)
          on conflict (user_id, event_id) where reason = 'racha'
          do update set points = excluded.points, note = excluded.note
          where public.points_ledger.points < excluded.points;
        end if;
      end if;
    else
      _run := 0;
    end if;
  end loop;

  -- Si todavía hay fechas en borrador por venir, la temporada no terminó.
  _future := _future or exists (
    select 1 from public.events e
    where e.status = 'borrador' and e.starts_at > now() and private.event_season(e.id) = _season
  );
  if not _future and _dates >= 2 and _attended = _dates and coalesce(_rules.asistencia_perfecta, 0) > 0 then
    insert into public.points_ledger (user_id, season_id, points, reason, event_id, note, created_by)
    values (_user, _season, _rules.asistencia_perfecta, 'asistencia_perfecta', _last, 'Fuiste a todas las fechas de la temporada', null)
    on conflict (user_id, season_id) where reason = 'asistencia_perfecta' do nothing;
  end if;
end;
$$;
revoke all on function private.award_streaks(uuid, uuid) from public;

-- Al registrar una asistencia (puerta o cuenta creada después): asistencia + rachas.
-- Nunca frena una entrada: si algo de los puntos falla, se avisa en el log y la entrada sigue.
create or replace function private.award_attendance_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  _season uuid;
  _points integer;
begin
  begin
    _season := private.event_season(new.event_id);
    if _season is null then
      return new;
    end if;
    select asistencia into _points from public.points_rules where id;
    if coalesce(_points, 0) > 0 then
      insert into public.points_ledger (user_id, season_id, points, reason, event_id, created_by)
      values (new.user_id, _season, _points, 'asistencia', new.event_id, null)
      on conflict (user_id, event_id) where reason = 'asistencia' do nothing;
    end if;
    perform private.award_streaks(new.user_id, _season);
  exception when others then
    raise warning 'award_attendance_points (%/%): %', new.event_id, new.user_id, sqlerrm;
  end;
  return new;
end;
$$;

-- ---------------------------------------------------------------- Crear la cuenta (+5)

-- Solo cuentas reales: la primera vez que la persona entra (contraseña, link o Google).
-- Las cuentas que crea Rio al regalar un QR no suman hasta que su dueño las activa.
create or replace function private.award_signup_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  _season uuid;
  _points integer;
begin
  if new.last_sign_in_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if old.last_sign_in_at is not null then
      return new;
    end if;
  end if;
  begin
    select registro into _points from public.points_rules where id;
    _season := private.current_season();
    if coalesce(_points, 0) > 0 and _season is not null
       and exists (select 1 from public.profiles where id = new.id) then
      insert into public.points_ledger (user_id, season_id, points, reason, note, created_by)
      values (new.id, _season, _points, 'registro', 'Creaste tu cuenta', null)
      on conflict (user_id) where reason = 'registro' do nothing;
    end if;
  exception when others then
    raise warning 'award_signup_points (%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function private.award_signup_points() from public;

create trigger on_auth_user_signed_in
after insert or update of last_sign_in_at on auth.users
for each row execute function private.award_signup_points();

-- Cuentas que ya existen y ya entraron alguna vez.
insert into public.points_ledger (user_id, season_id, points, reason, note, created_by)
select p.id, private.current_season(), (select registro from public.points_rules where id), 'registro', 'Creaste tu cuenta', null
from public.profiles p
join auth.users u on u.id = p.id
where u.last_sign_in_at is not null
  and private.current_season() is not null
  and (select registro from public.points_rules where id) > 0
on conflict (user_id) where reason = 'registro' do nothing;

-- ---------------------------------------------------------------- Entradas anuladas

-- Si se anula una entrada comprada, se descuentan los puntos de esa compra.
-- Si se anula una entrada canjeada con puntos (desde Vendidas), se cancela el canje y se devuelven.
create or replace function private.ticket_voided_points()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  _r public.reward_redemptions;
  _season uuid;
begin
  begin
    insert into public.points_ledger (user_id, season_id, points, reason, event_id, order_id, ticket_id, note, created_by)
    select l.user_id, l.season_id, -l.points, 'devolucion', l.event_id, l.order_id, l.ticket_id, 'Entrada anulada', null
    from public.points_ledger l
    where l.ticket_id = new.id and l.reason = 'compra'
    on conflict (ticket_id) where reason = 'devolucion' do nothing;

    if new.kind = 'premio' then
      update public.reward_redemptions
      set status = 'cancelado', cancelled_at = now(), cancelled_by = auth.uid()
      where ticket_id = new.id and status = 'usado'
      returning * into _r;
      if _r.id is not null then
        _season := private.current_season();
        if _r.points > 0 and _season is not null then
          insert into public.points_ledger (user_id, season_id, points, reason, redemption_id, note, created_by)
          values (_r.user_id, _season, _r.points, 'canje_devolucion', _r.id, left('Devolución: ' || _r.name, 200), null)
          on conflict (redemption_id) where reason = 'canje_devolucion' do nothing;
        end if;
        update public.rewards set stock = stock + 1 where id = _r.reward_id and stock is not null;
      end if;
    end if;
  exception when others then
    raise warning 'ticket_voided_points (%): %', new.id, sqlerrm;
  end;
  return new;
end;
$$;
revoke all on function private.ticket_voided_points() from public;

create trigger tickets_voided_points
after update of status on public.tickets
for each row
when (new.status = 'anulado' and old.status is distinct from 'anulado')
execute function private.ticket_voided_points();

-- ---------------------------------------------------------------- Puerta

create or replace function public.validate_access(_event_id uuid, _method public.scan_method, _value text)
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
begin
  if _uid is null or not (private.has_role('acreditador') or private.has_role('organizador')) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if not exists (select 1 from public.events where id = _event_id) then
    raise exception 'evento_inexistente';
  end if;

  if _method in ('qr', 'manual') then
    -- Un QR de canje (premio) no es una entrada: lo resuelve deliver_reward.
    if _raw ~ '/canje/' or exists (select 1 from public.reward_redemptions where code = _raw) then
      select count(*) into _count from public.access_scans where event_id = _event_id and result = 'permitido';
      return jsonb_build_object('result', 'rechazado', 'reason', 'es_canje', 'count', _count);
    end if;

    _code := regexp_replace(regexp_replace(_raw, '^.*/qr/', ''), '[?#/].*$', '');
    select * into _ticket from public.tickets where code = _code for update;

    if not found then
      _reason := 'no_registrado';
    else
      _person := _ticket.user_id;
      _kind := _ticket.kind::text;
      select coalesce(_ticket.holder_name, p.full_name) into _holder from public.profiles p where p.id = _ticket.user_id;
      _holder := coalesce(_holder, _ticket.holder_name);
      select name into _sector from public.ticket_types where id = _ticket.ticket_type_id;

      if _ticket.event_id <> _event_id then
        _reason := 'otro_evento';
        select name into _other_event from public.events where id = _ticket.event_id;
      elsif _ticket.status = 'anulado' then
        _reason := 'anulado';
      elsif _ticket.status = 'usado' then
        _reason := 'ya_usado';
        _previous_at := _ticket.used_at;
      else
        update public.tickets set status = 'usado', used_at = now(), used_by = _uid where id = _ticket.id;
        _result := 'permitido';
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
        select created_at into _previous_at from public.attendances where event_id = _event_id and user_id = _person;
        if found then
          _reason := 'ya_ingreso';
        else
          _result := 'permitido';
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

  insert into public.access_scans (event_id, method, result, reason, ticket_id, card_id, user_id, raw_value, scanned_by)
  values (_event_id, _method, _result, _reason, _ticket.id, _card.id, _person, _raw, _uid)
  returning id into _scan_id;

  -- La primera entrada de la persona en la noche registra la asistencia (y sus puntos, por trigger).
  if _result = 'permitido' and _person is not null then
    insert into public.attendances (event_id, user_id, method, first_scan_id)
    values (_event_id, _person, _method, _scan_id)
    on conflict do nothing
    returning true into _new_attendance;
  end if;

  -- Puntos por QR (nunca frenan la entrada).
  if _result = 'permitido' and _ticket.id is not null then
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
      raise warning 'validate_access puntos (%): %', _ticket.id, sqlerrm;
    end;
  end if;

  -- Puntos que sumó la persona con esta entrada.
  if _result = 'permitido' and _person is not null then
    select nullif(coalesce(sum(points), 0), 0)::integer into _points
    from public.points_ledger
    where user_id = _person and created_at = now()
      and reason in ('asistencia', 'racha', 'asistencia_perfecta', 'qr_extra');
  end if;

  select count(*) into _count from public.access_scans where event_id = _event_id and result = 'permitido';

  return jsonb_build_object(
    'result', _result,
    'reason', _reason,
    'kind', _kind,
    'holder', _holder,
    'sector', _sector,
    'previous_at', _previous_at,
    'other_event', _other_event,
    'count', _count,
    'points', _points,
    'rrpp', _is_rrpp
  );
end;
$$;

-- Entregar un premio en la puerta (QR de canje).
create or replace function public.deliver_reward(_event_id uuid, _value text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _raw text := left(trim(coalesce(_value, '')), 300);
  _code text;
  _r public.reward_redemptions;
  _start time;
  _end time;
  _result text := 'rechazado';
  _reason text;
  _holder text;
  _previous_at timestamptz;
  _count integer;
begin
  if _uid is null or not (private.has_role('acreditador') or private.has_role('organizador')) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if not exists (select 1 from public.events where id = _event_id) then
    raise exception 'evento_inexistente';
  end if;

  _code := regexp_replace(regexp_replace(_raw, '^.*/canje/', ''), '[?#/].*$', '');
  select * into _r from public.reward_redemptions where code = _code for update;

  if not found then
    _reason := 'canje_no_registrado';
  else
    select nullif(p.full_name, '') into _holder from public.profiles p where p.id = _r.user_id;
    select w.window_start, w.window_end into _start, _end from public.rewards w where w.id = _r.reward_id;
    if _r.status = 'cancelado' then
      _reason := 'canje_anulado';
    elsif _r.status = 'entregado' then
      _reason := 'canje_ya_entregado';
      _previous_at := _r.delivered_at;
    elsif _r.kind <> 'retiro' or _r.status <> 'pendiente' then
      _reason := 'canje_no_se_retira';
    elsif not private.event_live(_event_id) then
      _reason := 'canje_no_es_esta_noche';
    elsif not private.in_window(_start, _end) then
      _reason := 'canje_fuera_de_horario';
    else
      update public.reward_redemptions
      set status = 'entregado', delivered_at = now(), delivered_by = _uid, event_id = _event_id
      where id = _r.id;
      _result := 'permitido';
    end if;
  end if;

  select count(*) into _count from public.access_scans where event_id = _event_id and result = 'permitido';

  return jsonb_build_object(
    'result', _result,
    'reason', _reason,
    'kind', 'canje',
    'holder', _holder,
    'prize', _r.name,
    'window', case when _start is not null then to_char(_start, 'HH24:MI') || ' a ' || to_char(_end, 'HH24:MI') end,
    'previous_at', _previous_at,
    'count', _count,
    'points', null,
    'rrpp', false
  );
end;
$$;
revoke all on function public.deliver_reward(uuid, text) from public, anon;
grant execute on function public.deliver_reward(uuid, text) to authenticated;

-- ---------------------------------------------------------------- Invitaciones: el tope de 1000 incluye entradas canjeadas

create or replace function public.issue_invitation(_event_id uuid, _holder_name text, _holder_email text default null, _holder_phone text default null, _ticket_type_id uuid default null)
returns public.tickets
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _is_orga boolean := private.has_role('organizador');
  _is_rrpp boolean := private.has_role('rrpp');
  _name text := nullif(trim(regexp_replace(coalesce(_holder_name, ''), '\s+', ' ', 'g')), '');
  _email text := nullif(lower(trim(coalesce(_holder_email, ''))), '');
  _phone text := nullif(trim(coalesce(_holder_phone, '')), '');
  _event public.events;
  _access public.rrpp_event_access;
  _used integer;
  _total integer;
  _user_id uuid;
  _ticket public.tickets;
begin
  if _uid is null or not (_is_orga or _is_rrpp) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if _name is null or char_length(_name) > 80 then
    raise exception 'nombre_invalido';
  end if;
  if _email is null then
    raise exception 'email_requerido';
  end if;
  if _email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'email_invalido';
  end if;
  if _phone is not null and _phone !~ '^[+\d][\d\s()-]{5,29}$' then
    raise exception 'telefono_invalido';
  end if;

  select * into _event from public.events where id = _event_id;
  if not found then
    raise exception 'evento_inexistente';
  end if;
  if _ticket_type_id is not null and not exists (
    select 1 from public.ticket_types where id = _ticket_type_id and event_id = _event_id and is_active
  ) then
    raise exception 'sector_invalido';
  end if;

  select id into _user_id from public.profiles where lower(email) = _email limit 1;

  perform pg_advisory_xact_lock(hashtextextended('emitir:' || _event_id::text, 0));

  if exists (
    select 1 from public.tickets t
    where t.event_id = _event_id and t.status <> 'anulado'
      and (lower(t.holder_email) = _email or (_user_id is not null and t.user_id = _user_id))
  ) then
    raise exception 'ya_tiene_qr';
  end if;

  if not _is_orga then
    if _event.status <> 'publicado' or _event.starts_at < now() - interval '12 hours' then
      raise exception 'evento_no_disponible';
    end if;
    select * into _access from public.rrpp_event_access where event_id = _event_id and rrpp_id = _uid;
    if not found or not _access.enabled then
      raise exception 'rrpp_no_habilitado';
    end if;
    select count(*) into _used
    from public.tickets where event_id = _event_id and rrpp_id = _uid and status <> 'anulado';
    if _used >= _event.rrpp_invite_quota + _access.extra then
      raise exception 'cupo_agotado';
    end if;
    if _event.rrpp_total_cap is not null then
      select count(*) into _total
      from public.tickets
      where event_id = _event_id and (rrpp_id is not null or kind = 'premio') and status <> 'anulado';
      if _total >= _event.rrpp_total_cap then
        raise exception 'tope_alcanzado';
      end if;
    end if;
  end if;

  insert into public.tickets (event_id, user_id, holder_name, holder_email, holder_phone, kind, ticket_type_id, issued_by, rrpp_id)
  values (_event_id, _user_id, _name, _email, _phone, 'invitacion', _ticket_type_id, _uid, case when _is_orga then null else _uid end)
  returning * into _ticket;

  return _ticket;
end;
$$;

-- ---------------------------------------------------------------- Canjear

-- Fechas para las que se puede canjear una entrada libre: publicadas, no secretas,
-- que no terminaron y con cupo en el tope de QR sin cargo.
create or replace function public.reward_entry_events()
returns table (event_id uuid, slug text, name text, starts_at timestamptz, free_left integer)
language sql
stable
security definer
set search_path = ''
as $$
  select e.id, e.slug, e.name, e.starts_at, private.free_qr_left(e.id)
  from public.events e
  where e.status = 'publicado' and not e.is_locked
    and now() < e.starts_at + interval '3 hours'
    and coalesce(private.free_qr_left(e.id), 1) > 0
  order by e.starts_at
$$;
revoke all on function public.reward_entry_events() from public;
grant execute on function public.reward_entry_events() to anon, authenticated;

-- Catálogo con disponibilidad en este momento (horario, fechas, stock).
create or replace function public.rewards_catalog()
returns table (
  id uuid, name text, description text, photo_path text, points integer, kind public.reward_kind,
  window_start time, window_end time, discount_percent smallint, stock integer,
  available boolean, unavailable_reason text, caja_options text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _live boolean := private.live_event_id() is not null;
  _entry boolean := exists (select 1 from public.reward_entry_events());
  _options text[];
begin
  select coalesce(array_agg(w.name order by w.sort_order, w.points), '{}') into _options
  from public.rewards w
  where w.is_active and w.kind <> 'caja' and w.caja_weight > 0 and (w.stock is null or w.stock > 0);

  return query
    select w.id, w.name, w.description, w.photo_path, w.points, w.kind,
           w.window_start, w.window_end, w.discount_percent, w.stock,
           x.reason is null,
           x.reason,
           case when w.kind = 'caja' then _options end
    from public.rewards w
    cross join lateral (
      select case
        when w.stock is not null and w.stock <= 0 then 'sin_stock'
        when w.kind = 'retiro' and not (_live and private.in_window(w.window_start, w.window_end)) then 'fuera_de_horario'
        when w.kind = 'entrada' and not _entry then 'sin_fechas'
        when w.kind = 'caja' and cardinality(_options) = 0 then 'sin_stock'
      end as reason
    ) x
    where w.is_active
    order by w.sort_order, w.points, w.name;
end;
$$;
revoke all on function public.rewards_catalog() from public;
grant execute on function public.rewards_catalog() to anon, authenticated;

-- Emite la entrada libre de un canje (también las que salen de la caja).
create or replace function private.issue_reward_ticket(_redemption_id uuid, _event_id uuid)
returns public.tickets
language plpgsql
security definer
set search_path = ''
as $$
declare
  _r public.reward_redemptions;
  _event public.events;
  _profile public.profiles;
  _tt uuid;
  _ticket public.tickets;
begin
  select * into _r from public.reward_redemptions where id = _redemption_id for update;
  if not found or _r.kind <> 'entrada' or _r.status <> 'pendiente' or _r.ticket_id is not null then
    raise exception 'canje_no_disponible';
  end if;
  select * into _event from public.events where id = _event_id;
  if not found or _event.status <> 'publicado' or _event.is_locked or now() >= _event.starts_at + interval '3 hours' then
    raise exception 'fecha_no_disponible';
  end if;
  select * into _profile from public.profiles where id = _r.user_id;

  perform pg_advisory_xact_lock(hashtextextended('emitir:' || _event_id::text, 0));

  if exists (
    select 1 from public.tickets t
    where t.event_id = _event_id and t.status <> 'anulado'
      and (t.user_id = _r.user_id or (_profile.email is not null and lower(t.holder_email) = lower(_profile.email)))
  ) then
    raise exception 'ya_tiene_qr';
  end if;
  if coalesce(private.free_qr_left(_event_id), 1) <= 0 then
    raise exception 'sin_cupo';
  end if;

  select tt.id into _tt from public.ticket_types tt
  where tt.event_id = _event_id and tt.is_active
  order by tt.sort_order, tt.name
  limit 1;

  insert into public.tickets (event_id, user_id, holder_name, holder_email, kind, ticket_type_id, issued_by)
  values (_event_id, _r.user_id, nullif(_profile.full_name, ''), _profile.email, 'premio', _tt, _r.user_id)
  returning * into _ticket;

  update public.reward_redemptions
  set status = 'usado', used_at = now(), event_id = _event_id, ticket_id = _ticket.id
  where id = _r.id;
  return _ticket;
end;
$$;
revoke all on function private.issue_reward_ticket(uuid, uuid) from public;

-- Abre una caja sorpresa: sorteo ponderado entre los premios con peso y stock.
create or replace function private.open_box(_parent_id uuid)
returns public.reward_redemptions
language plpgsql
security definer
set search_path = ''
as $$
declare
  _parent public.reward_redemptions;
  _total integer;
  _pick numeric;
  _acc integer := 0;
  _opt public.rewards;
  _won public.rewards;
  _child public.reward_redemptions;
begin
  select * into _parent from public.reward_redemptions where id = _parent_id for update;
  select coalesce(sum(w.caja_weight), 0) into _total
  from public.rewards w
  where w.is_active and w.kind <> 'caja' and w.caja_weight > 0 and (w.stock is null or w.stock > 0);
  if _total <= 0 then
    raise exception 'caja_vacia';
  end if;

  _pick := random() * _total;
  for _opt in
    select * from public.rewards w
    where w.is_active and w.kind <> 'caja' and w.caja_weight > 0 and (w.stock is null or w.stock > 0)
    order by w.sort_order, w.id
    for update
  loop
    _acc := _acc + _opt.caja_weight;
    if _pick < _acc then
      _won := _opt;
      exit;
    end if;
  end loop;
  if _won.id is null then
    _won := _opt;
  end if;

  if _won.stock is not null then
    update public.rewards set stock = stock - 1 where id = _won.id;
  end if;

  insert into public.reward_redemptions (user_id, reward_id, kind, name, points, discount_percent, parent_id)
  values (_parent.user_id, _won.id, _won.kind, _won.name, 0, _won.discount_percent, _parent.id)
  returning * into _child;

  update public.reward_redemptions set status = 'usado', used_at = now() where id = _parent.id;
  return _child;
end;
$$;
revoke all on function private.open_box(uuid) from public;

-- Canjear puntos por un premio. Para la entrada libre hay que elegir la fecha.
create or replace function public.redeem_reward(_reward_id uuid, _event_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _reward public.rewards;
  _season uuid := private.current_season();
  _r public.reward_redemptions;
  _child public.reward_redemptions;
  _ticket public.tickets;
begin
  if _uid is null then
    raise exception 'sin_sesion' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('puntos:' || _uid::text, 0));

  select * into _reward from public.rewards where id = _reward_id and is_active for update;
  if not found then
    raise exception 'premio_no_disponible';
  end if;
  if _reward.stock is not null and _reward.stock <= 0 then
    raise exception 'sin_stock';
  end if;
  if _season is null then
    raise exception 'sin_temporada';
  end if;
  if private.points_balance(_uid) < _reward.points then
    raise exception 'puntos_insuficientes';
  end if;
  if _reward.kind = 'retiro'
     and (private.live_event_id() is null or not private.in_window(_reward.window_start, _reward.window_end)) then
    raise exception 'fuera_de_horario';
  end if;
  if _reward.kind = 'entrada' and _event_id is null then
    raise exception 'elegi_fecha';
  end if;

  insert into public.reward_redemptions (user_id, reward_id, kind, name, points, discount_percent, event_id)
  values (_uid, _reward.id, _reward.kind, _reward.name, _reward.points, _reward.discount_percent,
          case when _reward.kind = 'retiro' then private.live_event_id() end)
  returning * into _r;

  insert into public.points_ledger (user_id, season_id, points, reason, redemption_id, note, created_by)
  values (_uid, _season, -_reward.points, 'canje', _r.id, left(_reward.name, 200), null);

  if _reward.stock is not null then
    update public.rewards set stock = stock - 1 where id = _reward.id;
  end if;

  if _reward.kind = 'entrada' then
    _ticket := private.issue_reward_ticket(_r.id, _event_id);
  elsif _reward.kind = 'caja' then
    _child := private.open_box(_r.id);
  end if;

  return jsonb_build_object(
    'id', _r.id,
    'kind', _r.kind,
    'name', _r.name,
    'code', _r.code,
    'ticket_code', _ticket.code,
    'prize', case when _child.id is not null then jsonb_build_object(
      'id', _child.id, 'kind', _child.kind, 'name', _child.name, 'code', _child.code
    ) end,
    'balance', private.points_balance(_uid)
  );
end;
$$;
revoke all on function public.redeem_reward(uuid, uuid) from public, anon;
grant execute on function public.redeem_reward(uuid, uuid) to authenticated;

-- Elegir la fecha de una entrada libre que salió en la caja.
create or replace function public.claim_reward_entry(_redemption_id uuid, _event_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _ticket public.tickets;
begin
  if _uid is null then
    raise exception 'sin_sesion' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('puntos:' || _uid::text, 0));
  if not exists (select 1 from public.reward_redemptions where id = _redemption_id and user_id = _uid) then
    raise exception 'canje_no_disponible';
  end if;
  _ticket := private.issue_reward_ticket(_redemption_id, _event_id);
  return jsonb_build_object('ticket_code', _ticket.code);
end;
$$;
revoke all on function public.claim_reward_entry(uuid, uuid) from public, anon;
grant execute on function public.claim_reward_entry(uuid, uuid) to authenticated;

-- Cancelar un canje desde el panel: devuelve los puntos y el stock.
create or replace function public.cancel_redemption(_redemption_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  _r public.reward_redemptions;
  _child public.reward_redemptions;
  _ticket public.tickets;
  _season uuid := private.current_season();
begin
  if not private.has_role('organizador'::public.app_role) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  select * into _r from public.reward_redemptions where id = _redemption_id for update;
  if not found then
    raise exception 'canje_inexistente';
  end if;
  if _r.status = 'cancelado' then
    raise exception 'ya_cancelado';
  end if;
  if _r.status = 'entregado' then
    raise exception 'ya_entregado';
  end if;
  if _r.kind = 'descuento' and _r.status = 'usado' then
    raise exception 'descuento_usado';
  end if;
  if _r.kind = 'entrada' and _r.ticket_id is not null then
    select * into _ticket from public.tickets where id = _r.ticket_id for update;
    if found and _ticket.status = 'usado' then
      raise exception 'entrada_usada';
    end if;
  end if;
  if _r.kind = 'caja' then
    select * into _child from public.reward_redemptions where parent_id = _r.id for update;
    if _child.id is not null and _child.status <> 'pendiente' then
      raise exception 'caja_ya_usada';
    end if;
  end if;

  update public.reward_redemptions
  set status = 'cancelado', cancelled_at = now(), cancelled_by = auth.uid()
  where id = _r.id;

  if _ticket.id is not null and _ticket.status = 'valido' then
    update public.tickets set status = 'anulado' where id = _ticket.id;
  end if;
  if _child.id is not null then
    update public.reward_redemptions
    set status = 'cancelado', cancelled_at = now(), cancelled_by = auth.uid()
    where id = _child.id;
    update public.rewards set stock = stock + 1 where id = _child.reward_id and stock is not null;
  end if;
  if _r.reward_id is not null then
    update public.rewards set stock = stock + 1 where id = _r.reward_id and stock is not null;
  end if;
  if _r.points > 0 then
    if _season is null then
      raise exception 'sin_temporada';
    end if;
    insert into public.points_ledger (user_id, season_id, points, reason, redemption_id, note, created_by)
    values (_r.user_id, _season, _r.points, 'canje_devolucion', _r.id, left('Devolución: ' || _r.name, 200), null)
    on conflict (redemption_id) where reason = 'canje_devolucion' do nothing;
  end if;
end;
$$;
revoke all on function public.cancel_redemption(uuid) from public, anon;
grant execute on function public.cancel_redemption(uuid) to authenticated;

-- Página pública de un QR de canje (el código es el secreto, como en las entradas).
create or replace function public.get_redemption_by_code(_code text)
returns table (
  kind public.reward_kind, status public.redemption_status, name text, holder text,
  photo_path text, window_start time, window_end time, created_at timestamptz, delivered_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.kind, r.status, r.name, nullif(p.full_name, ''), w.photo_path, w.window_start, w.window_end, r.created_at, r.delivered_at
  from public.reward_redemptions r
  left join public.profiles p on p.id = r.user_id
  left join public.rewards w on w.id = r.reward_id
  where r.code = _code
$$;
revoke all on function public.get_redemption_by_code(text) from public;
grant execute on function public.get_redemption_by_code(text) to anon, authenticated;

-- ---------------------------------------------------------------- Ranking único

-- Puntos ganados en la temporada (los canjes no bajan el ranking). Sin ligas; el personal de Rio no compite.
create or replace function private.rewards_standings(_season_id uuid)
returns table (user_id uuid, points bigint, attendances bigint, pos bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with season_events as (
    select e.id from public.events e where private.event_season(e.id) = _season_id
  ),
  totals as (
    select l.user_id, sum(l.points) as points, max(l.created_at) as reached_at
    from public.points_ledger l
    where l.season_id = _season_id and l.reason not in ('canje', 'canje_devolucion')
    group by l.user_id
    having sum(l.points) > 0
  )
  select t.user_id, t.points,
         (select count(*) from public.attendances a where a.user_id = t.user_id and a.event_id in (select id from season_events)),
         row_number() over (order by t.points desc, t.reached_at, t.user_id)
  from totals t
  where not private.is_staff(t.user_id)
$$;
revoke all on function private.rewards_standings(uuid) from public;

create or replace function public.rewards_ranking(_season_id uuid default null, _limit integer default 50)
returns table (pos integer, name text, points integer, attendances integer, is_me boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select s.pos::integer,
         coalesce(nullif(btrim(regexp_replace(p.full_name, '\s+', ' ', 'g')), ''), 'Anónimo'),
         s.points::integer, s.attendances::integer,
         coalesce(s.user_id = auth.uid(), false)
  from private.rewards_standings(coalesce(_season_id, private.current_season())) s
  join public.profiles p on p.id = s.user_id
  order by s.pos
  limit least(greatest(coalesce(_limit, 50), 1), 200)
$$;
revoke all on function public.rewards_ranking(uuid, integer) from public;
grant execute on function public.rewards_ranking(uuid, integer) to anon, authenticated;

-- Resumen de puntos de la persona.
create or replace function public.my_rewards()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  _uid uuid := auth.uid();
  _season public.seasons;
  _season_points integer := 0;
  _attendances integer := 0;
  _pos integer;
  _players integer := 0;
begin
  if _uid is null then
    return null;
  end if;
  select * into _season from public.seasons where id = private.current_season();
  if _season.id is not null then
    select coalesce(sum(l.points), 0) into _season_points
    from public.points_ledger l
    where l.user_id = _uid and l.season_id = _season.id and l.reason not in ('canje', 'canje_devolucion');
    with st as (select * from private.rewards_standings(_season.id))
    select (select st.pos from st where st.user_id = _uid), (select count(*) from st)
    into _pos, _players;
    select count(*) into _attendances
    from public.attendances a
    where a.user_id = _uid and private.event_season(a.event_id) = _season.id;
  end if;
  return jsonb_build_object(
    'balance', private.points_balance(_uid),
    'season_id', _season.id,
    'season_name', _season.name,
    'season_ends_on', _season.ends_on,
    'season_points', _season_points,
    'attendances', _attendances,
    'position', _pos,
    'players', _players,
    'staff', private.is_staff(_uid)
  );
end;
$$;
revoke all on function public.my_rewards() from public, anon;
grant execute on function public.my_rewards() to authenticated;

-- Ranking del panel (con datos de contacto y saldo).
create or replace function public.admin_rewards_ranking(_season_id uuid)
returns table (pos integer, user_id uuid, full_name text, email text, phone text, points integer, attendances integer, balance integer, is_rrpp boolean)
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
    select s.pos::integer, s.user_id, p.full_name, p.email, p.phone, s.points::integer, s.attendances::integer,
           private.points_balance(s.user_id),
           exists (select 1 from public.user_roles r where r.user_id = s.user_id and r.role = 'rrpp')
    from private.rewards_standings(_season_id) s
    join public.profiles p on p.id = s.user_id
    order by s.pos
    limit 500;
end;
$$;
revoke all on function public.admin_rewards_ranking(uuid) from public, anon;
grant execute on function public.admin_rewards_ranking(uuid) to authenticated;

-- ---------------------------------------------------------------- Compra: puntos y descuento

alter table public.orders add column discount numeric(12, 2) not null default 0 check (discount >= 0);
comment on column public.orders.discount is 'Descuento RIO REWARDS aplicado al total.';

drop function public.create_ticket_order(uuid, uuid, jsonb);

create function public.create_ticket_order(_buyer uuid, _event_id uuid, _items jsonb, _redemption_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _event public.events;
  _buyer_profile public.profiles;
  _order_id uuid;
  _total numeric(12, 2) := 0;
  _count integer := 0;
  _item record;
  _tt public.ticket_types;
  _lines jsonb := '[]'::jsonb;
  _taken integer;
  _expires timestamptz := now() + interval '15 minutes';
  _superseded text[];
  _voucher public.reward_redemptions;
  _best integer := -1;
  _best_price numeric(12, 2) := 0;
  _discount numeric(12, 2) := 0;
  _line jsonb;
  _idx integer;
  _new_lines jsonb := '[]'::jsonb;
begin
  select * into _buyer_profile from public.profiles where id = _buyer;
  if not found then
    raise exception 'comprador_inexistente';
  end if;
  select * into _event from public.events where id = _event_id;
  if not found or _event.status <> 'publicado' then
    raise exception 'evento_no_disponible';
  end if;
  if jsonb_typeof(_items) <> 'array' or jsonb_array_length(_items) = 0 then
    raise exception 'pedido_vacio';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('venta:' || _event_id::text, 0));

  if (
    select count(*) from public.orders
    where user_id = _buyer and event_id = _event_id and kind = 'entradas' and created_at > now() - interval '1 hour'
  ) >= 3 then
    raise exception 'demasiados_intentos';
  end if;

  with cancelled as (
    update public.orders
    set status = 'cancelado'
    where user_id = _buyer and event_id = _event_id and kind = 'entradas' and status = 'pendiente'
    returning mp_preference_id
  )
  select coalesce(array_agg(mp_preference_id) filter (where mp_preference_id is not null), '{}') into _superseded from cancelled;

  for _item in
    select (x->>'ticket_type_id')::uuid as ticket_type_id, sum((x->>'quantity')::integer) as quantity
    from jsonb_array_elements(_items) x
    group by 1
  loop
    if _item.quantity is null or _item.quantity < 1 then
      raise exception 'cantidad_invalida';
    end if;
    select * into _tt from public.ticket_types where id = _item.ticket_type_id and event_id = _event_id;
    if not found or not private.ticket_type_on_sale(_tt, _event) then
      raise exception 'sector_no_disponible';
    end if;
    if _tt.quantity is not null then
      _taken := private.ticket_type_taken(_tt.id);
      if _taken + _item.quantity > _tt.quantity then
        raise exception 'sin_cupo';
      end if;
    end if;
    _count := _count + _item.quantity;
    _total := _total + _tt.price * _item.quantity;
    if _tt.price > _best_price then
      _best_price := _tt.price;
      _best := jsonb_array_length(_lines);
    end if;
    _lines := _lines || jsonb_build_object(
      'ticket_type_id', _tt.id,
      'name', _tt.name,
      'quantity', _item.quantity,
      'unit_price', _tt.price
    );
  end loop;

  if _count > 6 then
    raise exception 'maximo_por_compra';
  end if;

  -- Descuento RIO REWARDS: un canje de descuento por compra, sobre la entrada más cara.
  -- Va como su propia línea (cantidad 1, precio con descuento) para que Mercado Pago cobre lo mismo.
  if _redemption_id is not null then
    select * into _voucher from public.reward_redemptions where id = _redemption_id for update;
    if not found or _voucher.user_id <> _buyer or _voucher.kind <> 'descuento' or _voucher.status <> 'pendiente'
       or coalesce(_voucher.discount_percent, 0) <= 0 then
      raise exception 'descuento_no_disponible';
    end if;
    if _voucher.order_id is not null and exists (
      select 1 from public.orders o where o.id = _voucher.order_id and o.status = 'pendiente' and o.expires_at > now()
    ) then
      raise exception 'descuento_en_uso';
    end if;
    _discount := round(_best_price * _voucher.discount_percent / 100.0);
    if _best >= 0 and _discount > 0 and _discount < _best_price then
      for _line, _idx in select l, (o - 1)::integer from jsonb_array_elements(_lines) with ordinality as t(l, o) loop
        if _idx = _best then
          _new_lines := _new_lines || jsonb_build_object(
            'ticket_type_id', _line->>'ticket_type_id',
            'name', left((_line->>'name') || ' · descuento RIO REWARDS', 120),
            'quantity', 1,
            'unit_price', _best_price - _discount
          );
          if (_line->>'quantity')::integer > 1 then
            _new_lines := _new_lines || jsonb_set(_line, '{quantity}', to_jsonb((_line->>'quantity')::integer - 1));
          end if;
        else
          _new_lines := _new_lines || _line;
        end if;
      end loop;
      _lines := _new_lines;
      _total := _total - _discount;
    else
      _discount := 0;
    end if;
  end if;

  insert into public.orders (user_id, event_id, kind, status, total, currency, expires_at, discount)
  values (_buyer, _event_id, 'entradas', 'pendiente', _total, 'ARS', _expires, _discount)
  returning id into _order_id;

  insert into public.order_items (order_id, ticket_type_id, name, quantity, unit_price)
  select _order_id, (l->>'ticket_type_id')::uuid, l->>'name', (l->>'quantity')::integer, (l->>'unit_price')::numeric
  from jsonb_array_elements(_lines) l;

  if _voucher.id is not null and _discount > 0 then
    update public.reward_redemptions set order_id = _order_id where id = _voucher.id;
  end if;

  return jsonb_build_object(
    'order_id', _order_id,
    'total', _total,
    'discount', _discount,
    'expires_at', _expires,
    'event_name', _event.name,
    'event_slug', _event.slug,
    'buyer_email', _buyer_profile.email,
    'buyer_name', _buyer_profile.full_name,
    'items', _lines,
    'superseded_preferences', to_jsonb(_superseded)
  );
end;
$$;
revoke all on function public.create_ticket_order(uuid, uuid, jsonb, uuid) from public, anon, authenticated;
grant execute on function public.create_ticket_order(uuid, uuid, jsonb, uuid) to service_role;

create or replace function public.apply_mp_payment(_payment jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  _ref text := _payment->>'external_reference';
  _mp_status text := _payment->>'status';
  _detail text := _payment->>'status_detail';
  _status public.payment_status;
  _order public.orders;
  _event_id uuid;
  _buyer public.profiles;
  _amount numeric(12, 2) := coalesce((_payment->>'transaction_amount')::numeric, 0);
  _refunded numeric(12, 2) := coalesce((_payment->>'transaction_amount_refunded')::numeric, 0);
  _currency text := coalesce(_payment->>'currency_id', 'ARS');
  _updated timestamptz := coalesce((_payment->>'date_last_updated')::timestamptz, now());
  _pid uuid;
  _item record;
  _issued integer := 0;
  _oversold boolean := false;
  _tt public.ticket_types;
  _other_approved boolean;
  _season uuid;
  _compra integer;
begin
  if _ref is null or _ref !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return jsonb_build_object('ignored', 'sin_pedido');
  end if;
  if (_payment->>'id') is null then
    return jsonb_build_object('ignored', 'sin_id');
  end if;

  select event_id into _event_id from public.orders where id = _ref::uuid;
  if _event_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('venta:' || _event_id::text, 0));
  end if;

  select * into _order from public.orders where id = _ref::uuid for update;
  if not found or _order.kind <> 'entradas' then
    return jsonb_build_object('ignored', 'pedido_inexistente');
  end if;

  _status := case
    when _mp_status = 'approved' then 'aprobado'
    when _mp_status = 'in_mediation' then 'aprobado'
    when _mp_status = 'charged_back' and _detail = 'reimbursed' then 'aprobado'
    when _mp_status in ('refunded', 'charged_back') then 'reembolsado'
    when _mp_status = 'rejected' then 'rechazado'
    when _mp_status = 'cancelled' then 'cancelado'
    else 'pendiente'
  end::public.payment_status;

  insert into public.payments (order_id, user_id, provider, provider_payment_id, status, status_detail, amount, currency, raw)
  values (_order.id, _order.user_id, 'mercadopago', _payment->>'id', _status, _detail, _amount, _currency, _payment)
  on conflict (provider_payment_id) do update
    set status = case when public.payments.status = 'aprobado' and excluded.status = 'pendiente' then public.payments.status else excluded.status end,
        status_detail = excluded.status_detail,
        amount = excluded.amount,
        currency = excluded.currency,
        raw = excluded.raw
    where _updated >= coalesce((public.payments.raw->>'date_last_updated')::timestamptz, '-infinity'::timestamptz)
  returning id into _pid;
  if _pid is null then
    return jsonb_build_object('ignored', 'aviso_viejo', 'order_id', _order.id);
  end if;

  select exists (
    select 1 from public.payments p
    where p.order_id = _order.id and p.status = 'aprobado' and p.provider_payment_id <> _payment->>'id'
  ) into _other_approved;

  if _status = 'aprobado' then
    if _mp_status = 'in_mediation' then
      update public.orders set attention = 'en_disputa' where id = _order.id;
    end if;

    if _order.status in ('pagado', 'entregado', 'reembolsado') then
      if _other_approved then
        update public.orders set attention = 'pago_duplicado' where id = _order.id;
      end if;
      return jsonb_build_object('order_id', _order.id, 'order_status', _order.status);
    end if;

    if _currency <> _order.currency or (_amount - _refunded) < _order.total then
      update public.orders
      set attention = case when _refunded > 0 then 'reembolso_parcial' else 'monto_distinto' end
      where id = _order.id;
      return jsonb_build_object('order_id', _order.id, 'order_status', _order.status, 'attention', 'monto_distinto');
    end if;
    if exists (select 1 from public.order_items where order_id = _order.id and ticket_type_id is null) then
      update public.orders set attention = 'sin_sector' where id = _order.id;
      return jsonb_build_object('order_id', _order.id, 'order_status', _order.status, 'attention', 'sin_sector');
    end if;

    select * into _buyer from public.profiles where id = _order.user_id;
    for _item in select * from public.order_items where order_id = _order.id loop
      select * into _tt from public.ticket_types where id = _item.ticket_type_id;
      if _tt.quantity is not null
         and (_order.status = 'cancelado' or _order.expires_at is null or _order.expires_at <= now())
         and private.ticket_type_taken(_tt.id) + _item.quantity > _tt.quantity then
        _oversold := true;
      end if;
      insert into public.tickets (event_id, user_id, holder_name, holder_email, kind, ticket_type_id, order_id, issued_by)
      select _order.event_id, _order.user_id, nullif(_buyer.full_name, ''), _buyer.email, 'entrada', _item.ticket_type_id, _order.id, null
      from generate_series(1, _item.quantity);
      _issued := _issued + _item.quantity;
    end loop;

    update public.orders
    set status = 'pagado',
        paid_at = coalesce((_payment->>'date_approved')::timestamptz, now()),
        attention = case
          when _oversold then 'sin_cupo'
          when _mp_status = 'in_mediation' then 'en_disputa'
          when _refunded > 0 then 'reembolso_parcial'
          else attention end
    where id = _order.id;

    -- RIO REWARDS: puntos por entrada anticipada y descuento usado.
    update public.reward_redemptions
    set status = 'usado', used_at = now()
    where order_id = _order.id and kind = 'descuento' and status = 'pendiente';
    begin
      _season := private.event_season(_order.event_id);
      select compra into _compra from public.points_rules where id;
      if _season is not null and coalesce(_compra, 0) > 0 and _order.total > 0 then
        insert into public.points_ledger (user_id, season_id, points, reason, event_id, order_id, ticket_id, note, created_by)
        select _order.user_id, _season, _compra, 'compra', _order.event_id, _order.id, t.id, 'Entrada anticipada', null
        from public.tickets t
        where t.order_id = _order.id
        on conflict (ticket_id) where reason = 'compra' do nothing;
      end if;
    exception when others then
      raise warning 'apply_mp_payment puntos (%): %', _order.id, sqlerrm;
    end;

    return jsonb_build_object('order_id', _order.id, 'order_status', 'pagado', 'issued', _issued, 'oversold', _oversold);
  end if;

  if _status = 'reembolsado' and _order.status in ('pagado', 'entregado') then
    if _other_approved then
      update public.orders set attention = 'pago_duplicado' where id = _order.id;
      return jsonb_build_object('order_id', _order.id, 'order_status', _order.status);
    end if;
    -- Al anular, un trigger descuenta los puntos de compra de cada entrada.
    update public.tickets set status = 'anulado' where order_id = _order.id and status = 'valido';
    update public.orders
    set status = 'reembolsado',
        attention = case
          when exists (select 1 from public.tickets where order_id = _order.id and status = 'usado') then 'reembolso_con_uso'
          when _mp_status = 'charged_back' then 'contracargo'
          else attention end
    where id = _order.id;
    -- El descuento vuelve a quedar disponible.
    update public.reward_redemptions
    set status = 'pendiente', used_at = null, order_id = null
    where order_id = _order.id and kind = 'descuento' and status = 'usado';
    return jsonb_build_object('order_id', _order.id, 'order_status', 'reembolsado');
  end if;

  return jsonb_build_object('order_id', _order.id, 'order_status', _order.status, 'payment_status', _status);
end;
$$;

-- Descuentos que la persona puede usar en una fecha (sin los reservados en una compra en curso de otra fecha;
-- la de la misma fecha se reemplaza al volver a comprar).
create or replace function public.my_discounts(_event_id uuid)
returns table (id uuid, name text, discount_percent smallint)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.name, r.discount_percent
  from public.reward_redemptions r
  where r.user_id = auth.uid() and r.kind = 'descuento' and r.status = 'pendiente'
    and not exists (
      select 1 from public.orders o
      where o.id = r.order_id and o.status = 'pendiente' and o.expires_at > now()
        and o.event_id is distinct from _event_id
    )
  order by r.discount_percent desc, r.created_at
$$;
revoke all on function public.my_discounts(uuid) from public, anon;
grant execute on function public.my_discounts(uuid) to authenticated;

-- ---------------------------------------------------------------- Sectores con descripción

alter table public.ticket_types
  add constraint ticket_types_description_largo check (description is null or char_length(description) <= 300);

drop function public.event_ticket_offer(uuid);
create function public.event_ticket_offer(_event_id uuid)
returns table (ticket_type_id uuid, name text, description text, price numeric, available integer, on_sale boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select tt.id, tt.name, nullif(btrim(coalesce(tt.description, '')), ''), tt.price,
         case when tt.quantity is null then null
              else greatest(tt.quantity - private.ticket_type_taken(tt.id), 0) end,
         private.ticket_type_on_sale(tt, e)
  from public.ticket_types tt
  join public.events e on e.id = tt.event_id
  where tt.event_id = _event_id and e.status = 'publicado' and tt.is_active and tt.price > 0
  order by tt.sort_order, tt.name
$$;
revoke all on function public.event_ticket_offer(uuid) from public;
grant execute on function public.event_ticket_offer(uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------- Flyer cuadrado

alter table public.events add column flyer_square_path text;
alter table public.event_secrets add column flyer_square_path text;
comment on column public.events.flyer_square_path is 'Flyer cuadrado para la página del evento (opcional; si falta se recorta el original).';

alter table public.events drop constraint events_bloqueada_sin_pistas;
alter table public.events add constraint events_bloqueada_sin_pistas
  check (not is_locked or (name = 'Fecha secreta' and description = '' and flyer_path is null and flyer_square_path is null));

create or replace function public.reveal_event(_event_id uuid)
returns text
language plpgsql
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
      flyer_square_path = _secret.flyer_square_path,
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

-- ---------------------------------------------------------------- Métricas: entradas canjeadas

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
                when tk.kind = 'premio' then 'premio'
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
        'pase', count(*) filter (where origin = 'pase'),
        'premio', count(*) filter (where origin = 'premio')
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
               'premio', coalesce(c.premio, 0),
               'used', coalesce(c.used, 0)
             ) order by tt.sort_order, tt.name)
      from public.ticket_types tt
      left join (
        select ticket_type_id,
               count(*) filter (where origin = 'compra') as compra,
               count(*) filter (where origin = 'organizador') as organizador,
               count(*) filter (where origin = 'rrpp') as rrpp,
               count(*) filter (where origin = 'pase') as pase,
               count(*) filter (where origin = 'premio') as premio,
               count(*) filter (where status = 'usado') as used
        from live group by ticket_type_id
      ) c on c.ticket_type_id = tt.id
      where tt.event_id = _event_id and (tt.is_active or c.ticket_type_id is not null)
    ), '[]'::jsonb),
    'by_day', coalesce((
      select jsonb_agg(jsonb_build_object('day', d.day, 'compra', d.compra, 'organizador', d.organizador, 'rrpp', d.rrpp, 'premio', d.premio) order by d.day)
      from (
        select (created_at at time zone _tz)::date as day,
               count(*) filter (where origin = 'compra') as compra,
               count(*) filter (where origin = 'organizador') as organizador,
               count(*) filter (where origin = 'rrpp') as rrpp,
               count(*) filter (where origin = 'premio') as premio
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
    ), '[]'::jsonb),
    'rewards', (
      select jsonb_build_object(
        'redeemed', count(*) filter (where r.status <> 'cancelado' and r.points > 0),
        'delivered', count(*) filter (where r.status = 'entregado' and r.event_id = _event_id)
      )
      from public.reward_redemptions r
      where r.event_id = _event_id
    )
  ) into _result;

  return _result;
end;
$$;

-- ---------------------------------------------------------------- Fotos de premios

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reward-photos', 'reward-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "reward-photos: organizador lee" on storage.objects
  for select to authenticated
  using (bucket_id = 'reward-photos' and (select private.has_role('organizador'::public.app_role)));
create policy "reward-photos: organizador sube" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'reward-photos' and (select private.has_role('organizador'::public.app_role)));
create policy "reward-photos: organizador reemplaza" on storage.objects
  for update to authenticated
  using (bucket_id = 'reward-photos' and (select private.has_role('organizador'::public.app_role)));
create policy "reward-photos: organizador borra" on storage.objects
  for delete to authenticated
  using (bucket_id = 'reward-photos' and (select private.has_role('organizador'::public.app_role)));
