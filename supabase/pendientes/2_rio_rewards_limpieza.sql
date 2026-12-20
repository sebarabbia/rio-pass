-- RIO REWARDS: se van las ligas viejas. Aplicar recién cuando la web nueva ya está publicada
-- (la anterior todavía llamaba a estas funciones).
-- private.short_name queda: la búsqueda de invitados de la puerta la sigue usando.

drop function public.season_ranking(text, uuid, integer);
drop function public.my_ranking(uuid);
drop function public.admin_season_ranking(uuid, text);
drop function private.season_standings(uuid, boolean);

-- Premios por puesto: los reemplaza public.rewards. La tabla nunca llegó a tener filas;
-- si tuviera, se corta acá en vez de perderlas.
do $$
begin
  if exists (select 1 from public.season_prizes) then
    raise exception 'season_prizes tiene filas: revisarlas antes de borrarla';
  end if;
end;
$$;
drop table public.season_prizes;
