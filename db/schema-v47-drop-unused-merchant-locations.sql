-- Relief.lu — migration v47 : nettoyage après l'annulation du projet
-- "plusieurs points de vente" (v45/v46, voir le plan archivé et la
-- discussion du 2026-12-05 — testé avec un vrai commerçant, trop de trous
-- de fiabilité trouvés d'un coup : policy RLS manquante qui vidait le
-- panneau admin, panneau admin ne montrant qu'un point de vente par
-- entité, géocodage encore cassé pour "Luxembourg-Ville"). Tout le code
-- applicatif a été annulé (git revert) ; ceci supprime ce qui ne reste
-- plus utilisé nulle part côté base de données.

alter table bags drop column if exists location_id;
alter table favorites drop column if exists location_id;
alter table reviews drop column if exists location_id;
drop table if exists merchant_locations;

notify pgrst, 'reload schema';
