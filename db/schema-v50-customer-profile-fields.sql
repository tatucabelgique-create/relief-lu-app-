-- Relief.lu — migration v50 : "Détails du compte" (écran Profil, façon
-- TGTG, capture fournie le 2026-12-26) — nom, téléphone, pays, genre,
-- préférences alimentaires, date de naissance. Aucun de ces champs
-- n'existait avant (seul l'email du lien magique) : nouvelles colonnes sur
-- customer_profiles (créée en v48 pour le parrainage), toutes optionnelles.

alter table customer_profiles add column if not exists full_name text;
alter table customer_profiles add column if not exists phone text;
alter table customer_profiles add column if not exists country text;
alter table customer_profiles add column if not exists gender text;
alter table customer_profiles add column if not exists dietary_preferences text;
alter table customer_profiles add column if not exists birth_date date;

-- La policy "customers can set referred_by once" (v48) a un USING qui exige
-- referred_by is null — bloquerait toute 2e modification du profil une fois
-- le parrain déjà attribué. Nouvelle policy dédiée à l'édition du profil,
-- sans cette contrainte : la protection de referred_by/
-- referral_voucher_granted se fait désormais par trigger (ci-dessous,
-- même pattern que merchants_protect_financial_terms, schema-v41), pas par
-- la policy — indépendant de laquelle des deux policies UPDATE a laissé
-- passer la requête.
create policy "customers can update their own profile fields"
  on customer_profiles for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

create or replace function customer_profiles_protect_referral_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (
    new.referred_by is distinct from old.referred_by
    or new.referral_voucher_granted is distinct from old.referral_voucher_granted
  ) and not (
    auth.jwt() is null -- service_role (Edge Functions, trigger d'octroi du bon), jamais bloqué
    or (auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com' and auth.jwt() ->> 'aal' = 'aal2')
  ) then
    new.referred_by := old.referred_by;
    new.referral_voucher_granted := old.referral_voucher_granted;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_referral_fields_trigger on customer_profiles;
create trigger protect_referral_fields_trigger
  before update on customer_profiles
  for each row
  execute function customer_profiles_protect_referral_fields();

notify pgrst, 'reload schema';
