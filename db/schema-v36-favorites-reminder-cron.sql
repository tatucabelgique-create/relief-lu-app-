-- Relief.lu — migration v36 : rappel hebdomadaire "enregistrez vos favoris".
--
-- Notification marketing générique (façon TGTG), envoyée à TOUS les abonnés
-- push via l'Edge Function send-marketing-push déjà existante (aucune
-- modification de code requise). Tous les mardis à 11h30 heure du
-- Luxembourg.
--
-- pg_cron tourne en UTC et ne gère pas le fuseau (colonne "timezone" absente
-- de cron.job sur cette instance, pg_cron < 1.5 — même limitation déjà
-- acceptée pour send-daily-reminders). 11h30 Luxembourg = 10h30 UTC en hiver
-- (CET) / 09h30 UTC en été (CEST). Schedule ci-dessous en heure d'hiver ;
-- à repasser en '30 9 * * 2' au prochain changement d'heure d'été (dernier
-- dimanche de mars), puis revenir à '30 10 * * 2' au changement d'heure
-- d'hiver (dernier dimanche d'octobre).

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- URL "super-processor" = nom généré par Supabase pour send-marketing-push/index.ts.
-- "Verify JWT" désactivé sur cette fonction (Edge Functions → super-processor
-- → Settings) : pas besoin de header Authorization, la fonction a sa propre
-- protection via admin_secret.
-- admin_secret : le code de la fonction le lit dans le BODY JSON (pas dans un
-- header — voir le commentaire dans index.ts sur le préflight CORS qui
-- rejette les headers custom). Remplace <TON_MARKETING_PUSH_SECRET> par la
-- valeur de MARKETING_PUSH_SECRET (jamais commitée en clair dans Git).
select cron.schedule(
  'weekly-favorites-reminder',
  '30 10 * * 2',
  $$
  select net.http_post(
    url := 'https://ucxsqregeorfjakgomaj.supabase.co/functions/v1/super-processor',
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object(
      'title', 'Enregistrez vos favoris !',
      'body', 'Appuyez sur l''icône en forme de cœur sur le profil d''un magasin pour l''ajouter à vos favoris ! Essayez 🧡 maintenant',
      'url', '/',
      'admin_secret', '<TON_MARKETING_PUSH_SECRET>'
    )
  );
  $$
);
