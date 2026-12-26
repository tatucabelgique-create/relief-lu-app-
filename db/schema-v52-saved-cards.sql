-- Relief.lu — migration v52 : cartes bancaires enregistrées (écran Profil,
-- façon TGTG). Porté depuis LastBite (db/schema-25-saved-cards.sql — même
-- mécanique produit, même compte Stripe Connect en destination charges) :
-- un seul Stripe Customer par client relief.lu, réutilisé par
-- create-checkout-session (payment_intent_data.setup_future_usage) ET par
-- manage-payment-methods (liste/ajout/suppression). Rien à adapter pour le
-- modèle plus riche de relief.lu — la carte enregistrée vit sur le Customer
-- de la plateforme, indépendamment du commerçant/compte connecté choisi au
-- moment de chaque achat.

alter table customer_profiles add column if not exists stripe_customer_id text;

notify pgrst, 'reload schema';
