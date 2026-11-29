-- Relief.lu — migration v41 : durcissement sécurité suite à l'audit du
-- 2026-11-29 (3 failles critiques). Ne modifie aucun flux légitime existant
-- (AdminView.jsx bloque déjà toute action admin tant que aal2 n'est pas
-- atteint — voir AdminView.jsx:140 — donc exiger aal2 ici ne fait que faire
-- correspondre la base à ce que l'UI impose déjà).

-- ============================================================
-- 1) Un commerçant pouvait s'auto-attribuer commission_rate=0,
--    waive_service_fee=true ou stripe_fee_cents arbitraire via un appel
--    direct à l'API (la policy "merchants can update own row" ne filtre pas
--    par colonne) — zérotage silencieux et permanent de la commission
--    relief.lu. Même classe de faille que "verified" (v14) et
--    "stripe_account_id" (v18), jamais étendue à ces 3 colonnes ajoutées
--    depuis (v28/v29/v38). Même pattern de trigger, admin (email + aal2)
--    excepté.
-- ============================================================
create or replace function merchants_protect_financial_terms()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (
    new.commission_rate is distinct from old.commission_rate
    or new.waive_service_fee is distinct from old.waive_service_fee
    or new.stripe_fee_cents is distinct from old.stripe_fee_cents
  ) and not (
    auth.jwt() is null -- service_role (Edge Functions), jamais bloqué
    or (auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com' and auth.jwt() ->> 'aal' = 'aal2')
  ) then
    new.commission_rate := old.commission_rate;
    new.waive_service_fee := old.waive_service_fee;
    new.stripe_fee_cents := old.stripe_fee_cents;
  end if;
  return new;
end;
$$;

drop trigger if exists protect_merchant_financial_terms on merchants;
create trigger protect_merchant_financial_terms
  before update on merchants
  for each row
  execute function merchants_protect_financial_terms();

-- ============================================================
-- 2) La 2FA admin (TOTP, déjà imposée côté UI — AdminView.jsx) n'était
--    jamais revérifiée côté base : chaque policy "admin can ..." ne
--    contrôlait que l'email du JWT, atteignable dès le 1er facteur (lien
--    magique). Un jeton de session admin qui fuirait avant l'étape TOTP
--    donnerait donc un accès admin complet via un appel direct à l'API,
--    hors de l'app. On exige désormais aal2 partout où l'admin est identifié
--    par email — y compris dans les triggers "verified"/"stripe_account_id"
--    déjà existants (v14/v18), en défense en profondeur.
-- ============================================================

-- -- merchants : vérification + modification pour le compte d'un commerçant --
drop policy if exists "admin can update any merchant" on merchants;
create policy "admin can update any merchant"
  on merchants for update
  to authenticated
  using (auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com' and auth.jwt() ->> 'aal' = 'aal2');

create or replace function merchants_protect_verified()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.verified is distinct from old.verified
     and not (
       coalesce(auth.jwt() ->> 'email', '') = 'giovanni.ehp@gmail.com'
       and auth.jwt() ->> 'aal' = 'aal2'
     ) then
    new.verified := old.verified;
  end if;
  return new;
end;
$$;

create or replace function merchants_protect_stripe_account()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.stripe_account_id is distinct from old.stripe_account_id
     and auth.jwt() is not null
     and not (auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com' and auth.jwt() ->> 'aal' = 'aal2') then
    new.stripe_account_id := old.stripe_account_id;
  end if;
  return new;
end;
$$;

-- -- reservations : lecture globale pour la facturation --
drop policy if exists "admin can read all reservations" on reservations;
create policy "admin can read all reservations"
  on reservations for select
  to authenticated
  using (auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com' and auth.jwt() ->> 'aal' = 'aal2');

-- -- pwa_installs : lecture des stats d'installation --
drop policy if exists "admin can read pwa installs" on pwa_installs;
create policy "admin can read pwa installs"
  on pwa_installs for select
  to authenticated
  using (auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com' and auth.jwt() ->> 'aal' = 'aal2');

-- -- bags : publier/gérer un panier pour le compte d'un commerçant (v40) --
drop policy if exists "admin can insert bags for any merchant" on bags;
create policy "admin can insert bags for any merchant"
  on bags for insert
  to authenticated
  with check (
    auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com'
    and auth.jwt() ->> 'aal' = 'aal2'
    and exists (select 1 from merchants m where m.id = bags.merchant_id and m.verified = true)
  );

drop policy if exists "admin can update any bag" on bags;
create policy "admin can update any bag"
  on bags for update
  to authenticated
  using (auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com' and auth.jwt() ->> 'aal' = 'aal2');

-- ============================================================
-- 3) Policy de Storage trop permissive : "authenticated merchants can
--    upload bag photos" (schema-app.sql) ne vérifiait que bucket_id —
--    n'importe quel compte authentifié (pas forcément un commerçant)
--    pouvait écrire n'importe quel fichier à n'importe quel chemin dans ce
--    bucket PUBLIC, y compris dans le dossier d'un autre commerçant (la
--    convention "<uid>/..." n'était respectée que côté client, jamais
--    imposée côté serveur).
--
--    Fix : le premier segment du chemin doit être le auth.uid() de
--    l'uploadeur (couvre l'upload de son propre panier/logo/bannière, qu'il
--    soit déjà vérifié ou non — voir MerchantDashboard.jsx qui autorise
--    logo/bannière avant vérification), SAUF pour l'admin (email + aal2)
--    qui doit pouvoir uploader dans le dossier d'un commerçant pour son
--    compte (AdminPublishBagModal.jsx, EditMerchantModal.jsx "editer pour
--    le compte d'un commerçant").
--
--    Complété par une limite de taille/type sur le bucket lui-même —
--    aucune n'existait, ouvrant la porte à un bucket public utilisé comme
--    hébergeur de fichiers arbitraires.
-- ============================================================
drop policy if exists "authenticated merchants can upload bag photos" on storage.objects;
create policy "authenticated merchants can upload bag photos"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'bag-photos'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or (auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com' and auth.jwt() ->> 'aal' = 'aal2')
    )
  );

update storage.buckets
set file_size_limit = 15728640, -- 15 Mo : généreux pour une photo de téléphone non compressée
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/avif']
where id = 'bag-photos';

notify pgrst, 'reload schema';
