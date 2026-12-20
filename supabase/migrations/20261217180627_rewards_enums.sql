-- RIO REWARDS: valores nuevos de enums. Van solos en su migración porque un valor
-- agregado con ALTER TYPE no se puede usar en la misma transacción.
alter type public.points_reason add value if not exists 'registro';
alter type public.points_reason add value if not exists 'racha';
alter type public.points_reason add value if not exists 'asistencia_perfecta';
alter type public.points_reason add value if not exists 'qr_extra';
alter type public.points_reason add value if not exists 'invitado_rrpp';
alter type public.points_reason add value if not exists 'devolucion';
alter type public.points_reason add value if not exists 'canje';
alter type public.points_reason add value if not exists 'canje_devolucion';

-- Entrada libre canjeada con puntos.
alter type public.ticket_kind add value if not exists 'premio';

-- Tipos de premio y estados de un canje.
do $$ begin
  create type public.reward_kind as enum ('retiro', 'entrada', 'descuento', 'caja');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.redemption_status as enum ('pendiente', 'entregado', 'usado', 'cancelado');
exception when duplicate_object then null; end $$;
