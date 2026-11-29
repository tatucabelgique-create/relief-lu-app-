-- Relief.lu — migration v43 : regroupement des commerçants par enseigne
-- (pages statiques "marque" façon TGTG, voir scripts/generate-merchant-pages.mjs).
--
-- Golden Bean a aujourd'hui 2 fiches commerçant distinctes (Gare, Belval) —
-- rien en base ne les relie entre elles, à part la ressemblance de leur
-- business_name (pas fiable à détecter par du texte). PAUL va suivre le
-- même schéma dès son 2e emplacement luxembourgeois.
--
-- brand_slug est volontairement réglé uniquement par l'admin, jamais par le
-- commerçant lui-même : ça structure la façon dont relief.lu organise ses
-- pages (quelles fiches appartiennent à la même enseigne), pas une
-- information que le commerçant déclare sur son propre commerce. Même
-- schéma de protection que commission_rate/waive_service_fee/
-- stripe_fee_cents (merchants_protect_financial_terms, v41) : la policy
-- "merchants can update own row" ne filtre pas par colonne, donc sans ce
-- trigger un commerçant pourrait s'auto-assigner à n'importe quelle marque
-- via un appel API direct.

alter table merchants add column if not exists brand_slug text;

create or replace function merchants_protect_brand_slug()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.brand_slug is distinct from old.brand_slug
     and not (
       auth.jwt() is null -- service_role, jamais bloqué (même convention que les autres triggers protect_*)
       or (auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com' and auth.jwt() ->> 'aal' = 'aal2')
     ) then
    new.brand_slug := old.brand_slug;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_merchant_brand_slug on merchants;
create trigger protect_merchant_brand_slug
  before update on merchants
  for each row
  execute function merchants_protect_brand_slug();

notify pgrst, 'reload schema';
