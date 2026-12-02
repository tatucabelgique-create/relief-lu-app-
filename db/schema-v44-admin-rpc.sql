-- L'email admin était jusqu'ici une constante en clair dans src/lib/admin.js,
-- comparée directement à user.email dans Header.jsx/AdminView.jsx — donc
-- présente telle quelle dans le bundle JS livré à chaque visiteur (la
-- minification renomme les identifiants mais ne touche jamais au contenu
-- des chaînes de caractères). N'importe qui ouvrant les devtools pouvait
-- donc lire l'adresse admin en clair. Cette fonction déplace la
-- vérification côté serveur : le navigateur ne reçoit plus qu'un booléen.
create or replace function public.is_admin()
returns boolean
language sql
stable
as $$
  select auth.jwt() ->> 'email' = 'giovanni.ehp@gmail.com';
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;
