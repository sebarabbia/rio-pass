-- Entradas por mail: número de compra, número de cada entrada, cola de mails y reenvío.
-- La cola se llena con triggers dentro de la misma transacción del pago (una sola vez por
-- compra) y la vacía la Edge Function "mails". Si el mail falla, el pago no se entera.

create extension if not exists pg_net;
create extension if not exists pg_cron;

-- ------------------------------------------------------------ Número de compra
create or replace function private.order_number()
returns text
language sql
volatile
set search_path to ''
as $$
  -- Al azar (no correlativo) para no mostrar cuántas entradas se vendieron. Sin 0/O ni 1/I/L.
  select string_agg(substr('23456789ABCDEFGHJKMNPQRSTUVWXYZ', 1 + get_byte(b, i) % 31, 1), '')
  from (select extensions.gen_random_bytes(8) as b) r, generate_series(0, 7) i;
$$;

alter table public.orders add column number text not null default private.order_number();
alter table public.orders add constraint orders_number_key unique (number);

-- ------------------------------------------------------------ "Entrada 2 de 4"
alter table public.tickets add column order_position integer;

update public.tickets t
set order_position = n.pos
from (select id, row_number() over (partition by order_id order by created_at, id) as pos
      from public.tickets where order_id is not null) n
where n.id = t.id;

create or replace function private.ticket_order_position()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  if new.order_id is not null and new.order_position is null then
    select coalesce(max(order_position), 0) + 1 into new.order_position
    from public.tickets where order_id = new.order_id;
  end if;
  return new;
end;
$$;

create trigger tickets_order_position
before insert on public.tickets
for each row execute function private.ticket_order_position();

-- ------------------------------------------------------------ Cola de mails
create table public.email_outbox (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('compra', 'devolucion', 'pasada', 'anulada')),
  order_id uuid references public.orders (id) on delete cascade,
  ticket_id uuid references public.tickets (id) on delete cascade,
  to_email text not null,
  dedupe_key text not null unique,
  status text not null default 'pendiente' check (status in ('pendiente', 'enviando', 'enviado', 'descartado', 'error')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error text,
  requested_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index email_outbox_due_idx on public.email_outbox (next_attempt_at) where status in ('pendiente', 'enviando');
create index email_outbox_order_idx on public.email_outbox (order_id, created_at desc);
create index email_outbox_ticket_idx on public.email_outbox (ticket_id);
create index email_outbox_requested_by_idx on public.email_outbox (requested_by);

alter table public.email_outbox enable row level security;
revoke all on public.email_outbox from anon, authenticated;
grant select (id, kind, order_id, ticket_id, to_email, status, created_at, sent_at) on public.email_outbox to authenticated;
grant all on public.email_outbox to service_role;

create policy "email_outbox: mi compra u organizador" on public.email_outbox
for select to authenticated
using (
  (select private.has_role('organizador'))
  or (kind = 'compra' and exists (
    select 1 from public.orders o where o.id = order_id and o.user_id = (select auth.uid())
  ))
);

-- Despierta a la función que envía (pg_net sale recién después del commit).
create or replace function private.kick_mails()
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if exists (select 1 from public.email_outbox where status in ('pendiente', 'enviando') and next_attempt_at <= now()) then
    perform net.http_post(
      url := 'https://xupmwmmfdlumlvukoafa.supabase.co/functions/v1/mails',
      body := '{}'::jsonb,
      timeout_milliseconds := 5000
    );
  end if;
exception when others then
  raise warning 'kick_mails: %', sqlerrm; -- lo reintenta el cron
end;
$$;

create or replace function private.email_outbox_kick()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform private.kick_mails();
  return null;
end;
$$;

create trigger email_outbox_kick
after insert on public.email_outbox
for each statement execute function private.email_outbox_kick();

-- ------------------------------------------------------------ Qué dispara cada mail
create or replace function private.order_emails()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
declare
  _email text;
begin
  if new.kind <> 'entradas' then
    return null;
  end if;
  begin
    select email into _email from public.profiles where id = new.user_id;
    if new.status = 'pagado' and _email is not null then
      insert into public.email_outbox (kind, order_id, to_email, dedupe_key)
      values ('compra', new.id, _email, 'compra:' || new.id)
      on conflict (dedupe_key) do nothing;
    elsif new.status = 'reembolsado' then
      -- Un contracargo lo resuelve el banco: Rio no devolvió nada, así que no se dice eso.
      if _email is not null and (
        select p.raw->>'status' from public.payments p
        where p.order_id = new.id and p.status = 'reembolsado' order by p.updated_at desc limit 1
      ) is distinct from 'charged_back' then
        insert into public.email_outbox (kind, order_id, to_email, dedupe_key)
        values ('devolucion', new.id, _email, 'devolucion:' || new.id)
        on conflict (dedupe_key) do nothing;
      end if;
      -- A quienes les habían pasado una entrada de esta compra: se anuló en esta misma transacción.
      insert into public.email_outbox (kind, order_id, ticket_id, to_email, dedupe_key)
      select 'anulada', new.id, t.id, t.holder_email, 'anulada:' || t.id
      from public.tickets t
      where t.order_id = new.id and t.status = 'anulado' and t.updated_at = now()
        and t.user_id is distinct from new.user_id and t.holder_email is not null
      on conflict (dedupe_key) do nothing;
    end if;
  exception when others then
    raise warning 'order_emails (%): %', new.id, sqlerrm; -- nunca frena un pago
  end;
  return null;
end;
$$;

create trigger orders_emails
after update of status on public.orders
for each row
when (new.status is distinct from old.status and new.status in ('pagado', 'reembolsado'))
execute function private.order_emails();

create or replace function private.ticket_transfer_email()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  begin
    if new.holder_email is not null then
      -- requested_by: quien la pasó (puede no ser quien compró, si ya se había pasado antes).
      insert into public.email_outbox (kind, order_id, ticket_id, to_email, dedupe_key, requested_by)
      values ('pasada', new.order_id, new.id, new.holder_email, 'pasada:' || new.id || ':' || extract(epoch from new.transferred_at), old.user_id)
      on conflict (dedupe_key) do nothing;
    end if;
  exception when others then
    raise warning 'ticket_transfer_email (%): %', new.id, sqlerrm;
  end;
  return null;
end;
$$;

create trigger tickets_transfer_email
after update of transferred_at on public.tickets
for each row
when (new.transferred_at is not null and new.transferred_at is distinct from old.transferred_at)
execute function private.ticket_transfer_email();

-- ------------------------------------------------------------ Reenviar mis entradas
create or replace function public.resend_order_email(_order_id uuid)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  _uid uuid := auth.uid();
  _order public.orders;
  _email text;
begin
  select * into _order from public.orders where id = _order_id for update;
  if _uid is null or not found or _order.kind <> 'entradas'
     or (_order.user_id <> _uid and not private.has_role('organizador')) then
    raise exception 'pedido_inexistente';
  end if;
  if _order.status <> 'pagado' or not exists (
    select 1 from public.tickets t join public.events e on e.id = t.event_id
    where t.order_id = _order.id and t.user_id = _order.user_id and t.status = 'valido'
      and e.status <> 'cancelado' and e.starts_at > now() - interval '12 hours'
  ) then
    raise exception 'sin_entradas_validas';
  end if;
  select email into _email from public.profiles where id = _order.user_id;
  if _email is null then
    raise exception 'sin_email';
  end if;
  -- Ya hay uno por salir: no se encola otra copia, se lo adelanta.
  if exists (select 1 from public.email_outbox where order_id = _order.id and kind = 'compra' and status in ('pendiente', 'enviando')) then
    update public.email_outbox
    set to_email = _email, attempts = 0, next_attempt_at = least(next_attempt_at, now() + interval '1 minute')
    where order_id = _order.id and kind = 'compra' and status = 'pendiente';
    return _email;
  end if;
  if exists (select 1 from public.email_outbox where order_id = _order.id and kind = 'compra' and created_at > now() - interval '2 minutes')
     or (select count(*) from public.email_outbox where order_id = _order.id and kind = 'compra' and created_at > now() - interval '1 day') >= 5 then
    raise exception 'mail_reciente';
  end if;
  insert into public.email_outbox (kind, order_id, to_email, dedupe_key, requested_by)
  values ('compra', _order.id, _email, 'reenvio:' || gen_random_uuid(), _uid);
  return _email;
end;
$$;
revoke all on function public.resend_order_email(uuid) from public, anon;
grant execute on function public.resend_order_email(uuid) to authenticated;

-- ------------------------------------------------------------ Para la función que envía
create or replace function public.claim_emails(_limit integer default 5)
returns setof public.email_outbox
language sql
security definer
set search_path to ''
as $$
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
    order by next_attempt_at
    limit least(greatest(_limit, 1), 20)
    for update skip locked
  )
  returning o.*;
$$;
revoke all on function public.claim_emails(integer) from public, anon, authenticated;
grant execute on function public.claim_emails(integer) to service_role;

-- ------------------------------------------------------------ Pagos cuyo aviso no llegó
-- Si Mercado Pago no avisó y la persona no volvió a la web, el pago quedaría sin QR y sin mail.
-- Se consulta cada compra sin confirmar cada vez más espaciado, durante dos días.
alter table public.orders add column mp_checked_at timestamptz;

create or replace function private.stale_orders()
returns setof uuid
language sql
stable
security definer
set search_path to ''
as $$
  select o.id from public.orders o
  where o.kind = 'entradas' and o.status in ('pendiente', 'cancelado') and o.mp_preference_id is not null
    and o.created_at between now() - interval '2 days' and now() - interval '3 minutes'
    and (o.mp_checked_at is null or o.mp_checked_at < now() - greatest(interval '5 minutes', o.mp_checked_at - o.created_at))
    and not exists (select 1 from public.payments p where p.order_id = o.id and p.status = 'aprobado')
  order by o.mp_checked_at nulls first, o.created_at
  limit 5;
$$;

create or replace function public.claim_stale_orders()
returns setof uuid
language sql
security definer
set search_path to ''
as $$
  update public.orders set mp_checked_at = now()
  where id in (select o.id from public.orders o where o.id in (select private.stale_orders()) for update skip locked)
  returning id;
$$;
revoke all on function public.claim_stale_orders() from public, anon, authenticated;
grant execute on function public.claim_stale_orders() to service_role;

create or replace function private.kick_payments()
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if exists (select 1 from private.stale_orders()) then
    perform net.http_post(
      url := 'https://xupmwmmfdlumlvukoafa.supabase.co/functions/v1/pagos/conciliar',
      body := '{}'::jsonb,
      timeout_milliseconds := 5000
    );
  end if;
end;
$$;
revoke all on function private.kick_payments(), private.kick_mails(), private.stale_orders() from public, anon, authenticated;

-- A quién le pasé cada entrada de mi compra (sin el QR, que ya no es mío).
create or replace function public.order_passed_tickets(_order_id uuid)
returns table (id uuid, order_position integer, sector text, holder_name text)
language sql
stable
security definer
set search_path to ''
as $$
  select t.id, t.order_position, tt.name, t.holder_name
  from public.tickets t
  join public.orders o on o.id = t.order_id
  left join public.ticket_types tt on tt.id = t.ticket_type_id
  where t.order_id = _order_id and (o.user_id = auth.uid() or private.has_role('organizador')) and t.user_id is distinct from o.user_id
  order by t.order_position;
$$;
revoke all on function public.order_passed_tickets(uuid) from public, anon;
grant execute on function public.order_passed_tickets(uuid) to authenticated;

-- Reintentos y limpieza.
select cron.schedule('pagos-sin-confirmar', '*/5 * * * *', 'select private.kick_payments()');
select cron.schedule('mails-pendientes', '* * * * *', 'select private.kick_mails()');
select cron.schedule('limpieza-cron', '17 9 * * *', $$delete from cron.job_run_details where end_time < now() - interval '3 days'$$);

-- ------------------------------------------------------------ Página del QR
drop function public.get_ticket_by_code(text);
create function public.get_ticket_by_code(_code text)
returns table (kind public.ticket_kind, status public.ticket_status, holder_name text, sector text, used_at timestamptz,
  event_name text, event_slug text, event_starts_at timestamptz, event_venue text, event_flyer_path text,
  event_status public.event_status, order_position integer, order_tickets integer)
language sql
stable
security definer
set search_path to ''
as $$
  select t.kind, t.status, coalesce(t.holder_name, p.full_name), tt.name, t.used_at,
         e.name, e.slug, e.starts_at, e.venue, coalesce(e.flyer_path, e.flyer_square_path),
         e.status, t.order_position,
         (select count(*) from public.tickets x where x.order_id = t.order_id)::integer
  from public.tickets t
  join public.events e on e.id = t.event_id
  left join public.ticket_types tt on tt.id = t.ticket_type_id
  left join public.profiles p on p.id = t.user_id
  where t.code = _code
  limit 1;
$$;
revoke all on function public.get_ticket_by_code(text) from public;
grant execute on function public.get_ticket_by_code(text) to anon, authenticated, service_role;

-- ------------------------------------------------------------ Pasar entradas compradas
-- Se puede pasar más de una a la misma persona, o a alguien que ya tenía un QR: están pagas.
create or replace function public.transfer_ticket(_ticket_id uuid, _from uuid, _to_email text, _to_name text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  _ticket public.tickets;
  _event public.events;
  _to public.profiles;
  _email text := lower(trim(coalesce(_to_email, '')));
begin
  -- Primero el pedido y después la entrada, igual que al devolver: así no se traban entre sí.
  perform 1 from public.orders where id = (select order_id from public.tickets where id = _ticket_id) for key share;
  select * into _ticket from public.tickets where id = _ticket_id for update;
  if not found or _ticket.user_id is distinct from _from or _ticket.kind <> 'entrada' or _ticket.order_id is null then
    raise exception 'entrada_no_transferible';
  end if;
  if _ticket.status <> 'valido' then
    raise exception 'entrada_no_valida';
  end if;
  select * into _event from public.events where id = _ticket.event_id;
  if _event.status = 'cancelado' then
    raise exception 'evento_cancelado';
  end if;
  if _event.starts_at < now() - interval '6 hours' then
    raise exception 'evento_pasado';
  end if;
  select * into _to from public.profiles where lower(email) = _email limit 1;
  if not found then
    raise exception 'destinatario_sin_cuenta';
  end if;
  if _to.id = _from then
    raise exception 'mismo_destinatario';
  end if;

  update public.tickets
  set user_id = _to.id,
      holder_name = coalesce(nullif(trim(_to_name), ''), nullif(_to.full_name, ''), holder_name),
      holder_email = _to.email,
      code = private.random_token(16),
      transferred_at = now()
  where id = _ticket.id;
  return jsonb_build_object('ticket_id', _ticket.id, 'to', _to.id);
end;
$$;

-- ------------------------------------------------------------ Puerta: buscar también por mail o número de compra
create or replace function public.search_door_guests(_event_id uuid, _query text)
returns table (code text, holder text, sector text, status public.ticket_status, kind public.ticket_kind, used_at timestamptz, issuer text)
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  -- Se escapan los comodines de LIKE para que "%" o "_" se busquen literalmente.
  _raw text := btrim(coalesce(_query, ''));
  _q text := replace(replace(replace(private.fold(btrim(coalesce(_query, ''))), '\', '\\'), '%', '\%'), '_', '\_');
begin
  if not (private.has_role('acreditador') or private.has_role('organizador')) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if char_length(_q) < 2 then
    return;
  end if;
  return query
    select t.code, coalesce(t.holder_name, p.full_name), tt.name, t.status, t.kind, t.used_at,
           case when i.id is null then null else private.short_name(i.full_name) end
    from public.tickets t
    left join public.profiles p on p.id = t.user_id
    left join public.ticket_types tt on tt.id = t.ticket_type_id
    left join public.profiles i on i.id = t.issued_by
    left join public.orders o on o.id = t.order_id
    left join public.profiles b on b.id = o.user_id
    where t.event_id = _event_id
      and (
        private.fold(coalesce(t.holder_name, p.full_name)) like '%' || _q || '%'
        or (position('@' in _raw) > 0 and (
          lower(coalesce(t.holder_email, p.email)) = lower(_raw) or lower(b.email) = lower(_raw)))
        or o.number = upper(_raw)
      )
    order by (t.status = 'valido') desc, coalesce(t.holder_name, p.full_name), t.order_position
    limit 20;
end;
$$;
