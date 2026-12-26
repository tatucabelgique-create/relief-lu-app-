-- Relief.lu — migration v49 : "Recommander un commerce" (écran Profil,
-- façon TGTG). Un client cherche un nom ou un lieu (recherche libre, voir
-- searchPlaces dans src/lib/geolocation.js, déjà utilisée par
-- LocationPicker.jsx), confirme sur une carte, et envoie — stocké pour que
-- l'équipe business dev puisse le contacter, pas une fonctionnalité
-- publique : aucun retour visible au client au-delà d'un message de
-- confirmation à l'envoi.

create table if not exists business_recommendations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  business_name text not null,
  lat double precision,
  lng double precision,
  message text,
  created_at timestamptz not null default now()
);
alter table business_recommendations enable row level security;

create policy "customers can submit a recommendation"
  on business_recommendations for insert
  to authenticated
  with check (auth.uid() = user_id);

-- Lecture réservée à l'admin (même garde-fou que partout ailleurs, voir
-- schema-v41-security-hardening.sql) — un client ne doit jamais voir les
-- suggestions des autres.
create policy "admin can read recommendations"
  on business_recommendations for select
  to authenticated
  using (auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com' and auth.jwt() ->> 'aal' = 'aal2');

grant select, insert on public.business_recommendations to authenticated;
grant select, insert, update, delete on public.business_recommendations to service_role;

notify pgrst, 'reload schema';
