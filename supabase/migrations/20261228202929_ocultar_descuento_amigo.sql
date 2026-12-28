-- Rio Pass · el descuento del ticket amigo no se puede leer desde la web.
--
-- ticket_types es de lectura pública (tickets activos de fechas publicadas) y mostraba friend_percent: no
-- alcanzaba para comprar con descuento, pero sí para saber que existe. El panel lo lee de friend_links.
-- Va después de publicar la web que ya no lee esta columna.
-- OJO: una columna nueva de ticket_types que tenga que leer la web o el panel necesita su propio grant select.
revoke select on public.ticket_types from anon, authenticated;
grant select (id, event_id, name, description, price, currency, quantity, sales_start_at, sales_end_at,
              is_active, sort_order, created_at, updated_at, sale_paused)
  on public.ticket_types to anon, authenticated;
