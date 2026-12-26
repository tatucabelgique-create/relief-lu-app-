-- Relief.lu — migration v48 : programme de parrainage (bons de 2,50€).
--
-- Porté depuis LastBite (db/schema-24-referral-vouchers.sql — même société,
-- même mécanique produit), adapté sur 2 points propres à relief.lu :
--
--   1. Octroi du bon via un TRIGGER sur reservations (transition vers
--      payment_status='paid'), pas un appel ajouté dans stripe-webhook.
--      relief.lu a deux façons pour une réservation de devenir "payée" —
--      carte (stripe-webhook, via UPDATE reservations) ET espèces
--      (confirmCashPickup() dans reservations.js, même UPDATE direct,
--      schema-v39) — contrairement à LastBite qui n'a que le carte. Un
--      trigger réagit aux DEUX chemins avec un seul bout de logique, sans
--      dupliquer l'octroi dans reservations.js ET stripe-webhook/index.ts
--      (et sans risquer d'oublier l'un des deux si un 3e moyen de paiement
--      apparaît un jour).
--   2. RLS plus stricte sur customer_profiles.referred_by : LastBite ne
--      vérifie "pas déjà défini" que côté client (claimReferral) avant
--      l'upsert — ici la policy UPDATE elle-même refuse toute tentative une
--      fois referred_by déjà non-null, et bloque explicitement
--      l'auto-parrainage et toute tentative de passer
--      referral_voucher_granted à true depuis le client (seul service_role,
--      via le trigger ci-dessous, peut le faire).

create table if not exists customer_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  referred_by uuid references auth.users(id),
  referral_voucher_granted boolean not null default false,
  created_at timestamptz not null default now()
);
alter table customer_profiles enable row level security;

create policy "customers can read their own profile"
  on customer_profiles for select
  to authenticated
  using (auth.uid() = id);

create policy "customers can create their own profile"
  on customer_profiles for insert
  to authenticated
  with check (auth.uid() = id and referral_voucher_granted = false);

-- N'autorise la mise à jour que si referred_by n'est pas déjà défini (USING
-- porte sur la ligne AVANT modification) — une fois posé, plus aucune
-- tentative du client ne peut le changer. with check bloque en plus
-- l'auto-parrainage et le passage de referral_voucher_granted à true depuis
-- le client (seul le trigger plus bas, en security definer, peut le faire).
create policy "customers can set referred_by once"
  on customer_profiles for update
  to authenticated
  using (auth.uid() = id and referred_by is null)
  with check (auth.uid() = id and referral_voucher_granted = false and (referred_by is null or referred_by <> id));

grant select, insert, update on public.customer_profiles to authenticated;
grant select, insert, update, delete on public.customer_profiles to service_role;

create table if not exists vouchers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount_cents int not null,
  status text not null default 'active', -- active | redeemed | expired
  source text not null default 'referral',
  created_at timestamptz not null default now(),
  redeemed_at timestamptz,
  redeemed_reservation_id uuid references reservations(id)
);
alter table vouchers enable row level security;

create policy "customers can read their own vouchers"
  on vouchers for select
  to authenticated
  using (auth.uid() = user_id);
-- Pas de policy insert/update/delete pour authenticated : seuls le trigger
-- d'octroi ci-dessous et create-checkout-session (consommation à l'achat,
-- tous deux en security definer / clé service_role, qui contournent RLS)
-- touchent cette table — jamais le client directement.

grant select on public.vouchers to authenticated;
grant select, insert, update, delete on public.vouchers to service_role;

alter table reservations add column if not exists voucher_id uuid references vouchers(id);

-- ---------- release_reservation() : restaure le bon consommé, comme le stock ----------
-- Reprend exactement la version v12 (vérification auth.uid() = propriétaire,
-- nécessaire depuis que le client l'appelle directement en plus du webhook)
-- en ajoutant seulement la restauration du bon.
create or replace function release_reservation(p_reservation_id uuid)
returns void as $$
declare
  v_bag_id uuid;
  v_qty int;
  v_user_id uuid;
  v_voucher_id uuid;
begin
  select bag_id, quantity, user_id, voucher_id into v_bag_id, v_qty, v_user_id, v_voucher_id
    from reservations where id = p_reservation_id and payment_status = 'pending';

  if v_bag_id is null then
    return; -- déjà traité, ou introuvable — idempotent, pas d'erreur
  end if;

  if auth.uid() is not null and auth.uid() <> v_user_id then
    return;
  end if;

  update reservations set payment_status = 'failed', status = 'cancelled' where id = p_reservation_id;

  update bags
    set quantity_left = quantity_left + v_qty,
        status = case when status = 'sold_out' then 'active' else status end
    where id = v_bag_id;

  if v_voucher_id is not null then
    update vouchers set status = 'active', redeemed_at = null, redeemed_reservation_id = null where id = v_voucher_id;
  end if;
end;
$$ language plpgsql security definer;

-- ---------- Octroi du bon : trigger sur la transition vers payment_status='paid' ----------
create or replace function grant_referral_voucher_if_eligible()
returns trigger as $$
declare
  v_referrer uuid;
  v_already_granted boolean;
  v_paid_count int;
begin
  if new.payment_status <> 'paid' or old.payment_status = 'paid' or new.user_id is null then
    return new;
  end if;

  select referred_by, referral_voucher_granted into v_referrer, v_already_granted
    from customer_profiles where id = new.user_id;

  if v_referrer is null or v_already_granted then
    return new;
  end if;

  -- Doit être la 1re réservation payée de l'ami parrainé (pas juste
  -- connecté) — compte après la mise à jour, donc cette résa-ci est déjà
  -- incluse : =1 veut dire "c'est la seule".
  select count(*) into v_paid_count from reservations where user_id = new.user_id and payment_status = 'paid';

  if v_paid_count = 1 then
    insert into vouchers (user_id, amount_cents, source) values (v_referrer, 250, 'referral');
    update customer_profiles set referral_voucher_granted = true where id = new.user_id;
  end if;

  return new;
end;
$$ language plpgsql security definer;

drop trigger if exists grant_referral_voucher_trigger on reservations;
create trigger grant_referral_voucher_trigger
  after update on reservations
  for each row
  execute function grant_referral_voucher_if_eligible();

notify pgrst, 'reload schema';
