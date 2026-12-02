// @ts-check
// Seul un compte a accès aux outils admin. La vérification se fait côté
// serveur (fonction Postgres is_admin(), voir db/schema-v44-admin-rpc.sql)
// plutôt que par une constante email comparée ici : avant ce changement,
// l'adresse admin était un export en clair utilisé directement dans
// Header/AdminView, donc présente en texte lisible dans le bundle JS livré
// à chaque visiteur (devtools → Sources). Le navigateur ne reçoit
// désormais qu'un booléen en réponse à l'appel RPC.
import { supabase } from "./supabase";

export async function checkIsAdmin() {
  const { data, error } = await supabase.rpc("is_admin");
  if (error) {
    console.error(error);
    return false;
  }
  return data === true;
}
