// @ts-check — typage JS allégé (voir audit sécurité 2026-11-29, pas de TypeScript sur ce projet) : purement informatif pour l'éditeur, n'affecte ni le build Vite ni le comportement.
import { supabase } from "./supabase";

// Couvert par la policy RLS "customers can submit a recommendation"
// (schema-v49) — aucune lecture côté client, l'admin consulte la table
// directement (dashboard Supabase), pas d'écran de suivi pour l'instant.
// lat/lng viennent de la recherche Photon (RecommendBusinessScreen.jsx,
// searchPlaces dans lib/geolocation.js) — un lieu précis plutôt qu'un simple
// texte de ville, pour que l'équipe business dev retrouve l'endroit exact.
export async function submitBusinessRecommendation(userId, { businessName, lat, lng, message }) {
  const { error } = await supabase.from("business_recommendations").insert({
    user_id: userId,
    business_name: businessName.trim(),
    lat,
    lng,
    message: message?.trim() || null,
  });
  if (error) throw error;
}
