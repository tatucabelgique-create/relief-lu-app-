-- Relief.lu — migration v42 : verrouille les colonnes modifiables d'une
-- réservation par un commerçant (audit sécurité du 2026-11-29, point
-- "Important" #7 — le dernier restant après les 3 critiques de la v41).
--
-- La policy "merchants can update reservations on their own bags"
-- (schema-app.sql) n'a pas de WITH CHECK : Postgres RLS ne filtre que les
-- LIGNES accessibles, pas les COLONNES modifiables sur ces lignes. Un
-- commerçant pouvait donc, via un appel API direct (hors de l'app),
-- modifier n'importe quelle colonne d'une réservation sur l'un de ses
-- sachets — email, quantity, pickup_code, payment_method... — alors que le
-- code de l'app (reservations.js) ne touche jamais que status/payment_status.
--
-- Fix : un trigger (même famille que merchants_protect_financial_terms,
-- v41) qui, pour toute session normale (ni service_role/webhook, ni admin
-- avec 2FA validée), verrouille toutes les colonnes sauf status et
-- payment_status, et ne laisse passer que les transitions que l'app
-- effectue réellement :
--   - confirmed -> picked_up / no_show            (updateReservationStatus)
--   - pending -> paid, si payment_method = cash    (confirmCashPickup)
--   - confirmed -> cancelled et pending -> failed  (cancelPendingReservationsForBag
--                                                    côté commerçant, et
--                                                    release_reservation()
--                                                    côté client — même
--                                                    transition dans les
--                                                    deux cas)
-- Toute autre tentative de transition (ex. marquer "paid" une résa carte
-- sans jamais passer par Stripe) est silencieusement annulée, comme les
-- autres triggers de protection du projet.

create or replace function reservations_protect_fixed_columns()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- service_role (webhook Stripe, cron de libération, fonctions RPC
  -- security definer) : jamais bloqué, même convention que
  -- merchants_protect_stripe_account (v18) — confirmé en prod par les
  -- triggers déjà en place.
  if auth.jwt() is null then
    return new;
  end if;

  -- Admin avec 2FA validée (même règle que les policies durcies en v41) :
  -- accès complet. Aucune policy d'update n'existe aujourd'hui pour
  -- l'admin sur "reservations" (seulement en lecture), mais ce garde-fou
  -- est gratuit et cohérent avec le reste du projet si ça change un jour.
  if auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com' and auth.jwt() ->> 'aal' = 'aal2' then
    return new;
  end if;

  -- Session normale (commerçant, via la policy sans WITH CHECK) : verrouille
  -- tout ce que l'app ne modifie jamais directement.
  new.bag_id := old.bag_id;
  new.user_id := old.user_id;
  new.email := old.email;
  new.quantity := old.quantity;
  new.pickup_code := old.pickup_code;
  new.payment_method := old.payment_method;
  new.customer_phone := old.customer_phone;
  new.phone_contact_consent := old.phone_contact_consent;
  new.created_at := old.created_at;
  new.stripe_session_id := old.stripe_session_id;
  new.stripe_payment_intent_id := old.stripe_payment_intent_id;

  if new.status is distinct from old.status
     and not (old.status = 'confirmed' and new.status in ('picked_up', 'no_show', 'cancelled')) then
    new.status := old.status;
  end if;

  if new.payment_status is distinct from old.payment_status
     and not (
       (old.payment_status = 'pending' and new.payment_status = 'paid' and old.payment_method = 'cash')
       or (old.payment_status = 'pending' and new.payment_status = 'failed')
     ) then
    new.payment_status := old.payment_status;
  end if;

  return new;
end;
$$;

drop trigger if exists protect_reservations_fixed_columns on reservations;
create trigger protect_reservations_fixed_columns
  before update on reservations
  for each row
  execute function reservations_protect_fixed_columns();

-- ============================================================
-- Point "Mineur" #8 de l'audit : reserve_bag() était accordée à "anon" sans
-- usage légitime — la fonction exige systématiquement auth.uid() non-null
-- (voir "if v_user_id is null then raise exception", schema-v39) et lève
-- donc toujours une erreur pour un appelant anonyme. Retirer anon réduit la
-- surface/le bruit sans changer aucun comportement réel.
-- ============================================================
revoke execute on function reserve_bag(uuid, int, text, text, boolean) from anon;

notify pgrst, 'reload schema';
