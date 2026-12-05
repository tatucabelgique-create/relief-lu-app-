-- Relief.lu — migration v45 : points de vente multiples sous une seule
-- entité (voir /Users/mac/.claude/plans/transient-tickling-wombat.md pour
-- le contexte complet — PAUL/Golden Bean ont besoin d'un seul compte/Stripe
-- Connect/commission gérant plusieurs adresses physiques).
--
-- Étape 1/2 UNIQUEMENT : purement additive, zéro changement de
-- comportement. On crée la table merchant_locations et on ajoute
-- location_id (nullable) sur bags/favorites/reviews, backfillé depuis les
-- colonnes merchant_id existantes — qui restent en place et pleinement
-- fonctionnelles. Aucune policy RLS existante n'est touchée ici. La
-- bascule (RLS sur location_id, suppression des anciennes colonnes
-- merchant_id/address/lat/lng.../sur merchants) ne doit arriver que dans
-- une migration séparée, une fois le code frontend (Phase 2 du plan)
-- déployé et vérifié de bout en bout — sinon le site casse entre les deux
-- déploiements.

create table if not exists merchant_locations (
  id uuid primary key default gen_random_uuid(),
  merchant_id uuid not null references merchants(id) on delete cascade,
  business_name text not null,
  address text not null,
  -- postal_code/city pas "not null" : au moins un commerçant existant
  -- (Cake&Go) a un code postal manquant en base malgré une adresse/des
  -- coordonnées valides -- la contrainte stricte faisait échouer le
  -- backfill. Mêmes colonnes que sur merchants aujourd'hui (schema-v31),
  -- qui n'imposait déjà aucune contrainte not-null dessus.
  postal_code text,
  city text,
  lat double precision,
  lng double precision,
  logo_url text,
  banner_url text,
  phone text,
  created_at timestamptz not null default now()
);

alter table merchant_locations enable row level security;

-- Mêmes règles que "merchants" aujourd'hui (schema-app.sql) : le
-- commerçant gère ses propres points de vente, tout le monde peut les lire
-- (nécessaire pour la carte/les fiches publiques), l'admin peut tout
-- modifier sous 2FA (même garde-fou aal2 que le reste de l'audit sécurité).
-- "drop policy if exists" d'abord : rend ce script rejouable sans erreur
-- si une tentative précédente a échoué après avoir déjà créé la table.
drop policy if exists "merchants can read own locations" on merchant_locations;
create policy "merchants can read own locations"
  on merchant_locations for select
  to authenticated
  using (auth.uid() = merchant_id);

drop policy if exists "merchants can insert own locations" on merchant_locations;
create policy "merchants can insert own locations"
  on merchant_locations for insert
  to authenticated
  with check (auth.uid() = merchant_id);

drop policy if exists "merchants can update own locations" on merchant_locations;
create policy "merchants can update own locations"
  on merchant_locations for update
  to authenticated
  using (auth.uid() = merchant_id);

drop policy if exists "anyone can read location info" on merchant_locations;
create policy "anyone can read location info"
  on merchant_locations for select
  to anon
  using (true);

drop policy if exists "admin can update any location" on merchant_locations;
create policy "admin can update any location"
  on merchant_locations for update
  to authenticated
  using (auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com' and auth.jwt() ->> 'aal' = 'aal2');

-- Backfill : un point de vente par commerçant déjà inscrit, même id que la
-- ligne merchants d'origine (voir le plan — permet de backfiller
-- bags/favorites/reviews sans aucun remappage de valeurs, juste une copie
-- de colonne).
insert into merchant_locations (id, merchant_id, business_name, address, postal_code, city, lat, lng, logo_url, banner_url, phone)
select id, id, business_name, address, postal_code, city, lat, lng, logo_url, banner_url, phone
from merchants
where address is not null
on conflict (id) do nothing;

alter table bags add column if not exists location_id uuid references merchant_locations(id);
update bags set location_id = merchant_id where location_id is null;

alter table favorites add column if not exists location_id uuid references merchant_locations(id);
update favorites set location_id = merchant_id where location_id is null;

alter table reviews add column if not exists location_id uuid references merchant_locations(id);
update reviews set location_id = merchant_id where location_id is null;

notify pgrst, 'reload schema';
