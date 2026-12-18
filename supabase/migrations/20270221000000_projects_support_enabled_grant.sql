-- Läsrätten på projects ges kolumn för kolumn (se 20270211000001_hide_money_from_customers.sql).
-- Den nya kolumnen support_enabled saknade läsrätt, så alla frågor som läste den nekades
-- ("permission denied for table projects") och Kunder blev tom. RLS styr fortfarande vilka rader man ser.
grant select (support_enabled) on public.projects to authenticated;
