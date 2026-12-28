-- Las invitaciones también mandan su QR por mail. Hasta ahora la cola se llenaba solo con
-- compras y entradas pasadas: a un invitado no le llegaba nada.

alter table public.email_outbox drop constraint email_outbox_kind_check;
alter table public.email_outbox add constraint email_outbox_kind_check
  check (kind in ('compra', 'devolucion', 'pasada', 'anulada', 'invitacion'));

create function private.invitation_email()
returns trigger
language plpgsql
security definer
set search_path to ''
as $$
begin
  begin
    -- Los QR que se le entregan a un RRPP para regalar son suyos hasta que los pasa: ahí sale el mail.
    if new.rrpp_id is not null and new.user_id = new.rrpp_id then
      return null;
    end if;
    -- La fecha de prueba se llena con mil invitaciones inventadas: ni se encolan.
    if not exists (select 1 from public.events e where e.id = new.event_id and e.is_test) then
      insert into public.email_outbox (kind, ticket_id, to_email, dedupe_key, requested_by)
      values ('invitacion', new.id, new.holder_email, 'invitacion:' || new.id, new.issued_by)
      on conflict (dedupe_key) do nothing;
    end if;
  exception when others then
    raise warning 'invitation_email (%): %', new.id, sqlerrm; -- nunca frena la invitación
  end;
  return null;
end;
$$;
revoke execute on function private.invitation_email() from public;

create trigger tickets_invitation_email
after insert on public.tickets
for each row
when (new.kind = 'invitacion' and new.status = 'valido' and new.holder_email is not null)
execute function private.invitation_email();

-- Gmail deja mandar unos 500 por día. Primero lo que se pagó; los QR sin cargo (invitaciones,
-- y las que se pasan), hasta 350 cada 24 horas: si se cargan muchas juntas, las que faltan salen solas al día siguiente.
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
      and (not (kind = 'invitacion' or (kind = 'pasada' and order_id is null)) or (
        select count(*) from public.email_outbox s
        where (s.kind = 'invitacion' or (s.kind = 'pasada' and s.order_id is null)) and s.sent_at > now() - interval '24 hours'
      ) < 350)
    order by (kind = 'invitacion' or (kind = 'pasada' and order_id is null)), next_attempt_at
    limit least(greatest(_limit, 1), 20)
    for update skip locked
  )
  returning o.*;
$$;
