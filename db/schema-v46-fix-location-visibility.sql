-- Relief.lu — migration v46 : corrige la même policy RLS trop restrictive
-- que schema-v8-merchant-visibility-fix.sql, cette fois sur
-- merchant_locations (v45) — oubli en écrivant la migration précédente
-- alors que le correctif exact existe déjà pour "merchants" depuis v8.
--
-- "anyone can read location info" ne s'appliquait qu'au rôle "anon" — un
-- client ou un admin CONNECTÉ (authenticated) qui n'est pas le propriétaire
-- de ce point de vente n'avait donc accès à AUCUNE ligne de
-- merchant_locations autre que les siennes. Conséquence concrète : dès que
-- listMerchants() (panneau admin) ou n'importe quelle jointure
-- bags→merchant_locations se fait depuis une session connectée, la
-- jointure renvoie vide pour toute ligne qui n'appartient pas à
-- l'utilisateur connecté — ce qui a fait disparaître TOUS les commerçants
-- du panneau admin (verified/non-verified) dès le déploiement de v45.

alter policy "anyone can read location info"
  on merchant_locations
  to anon, authenticated
  using (true);

notify pgrst, 'reload schema';
