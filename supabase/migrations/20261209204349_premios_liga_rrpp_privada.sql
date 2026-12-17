-- Los premios de la liga RRPP son internos: un cliente no debe saber que esa liga existe.
drop policy if exists "season_prizes: lectura pública" on public.season_prizes;

create policy "season_prizes: lectura liga clientes" on public.season_prizes
  for select to anon, authenticated using (league = 'clientes');

create policy "season_prizes: lectura liga rrpp" on public.season_prizes
  for select to authenticated using (
    league = 'rrpp'
    and ((select private.has_role('rrpp'::public.app_role))
         or (select private.has_role('organizador'::public.app_role)))
  );
