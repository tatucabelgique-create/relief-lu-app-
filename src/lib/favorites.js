import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase";

// Favoris par point de vente (décision produit, pas par enseigne) — voir
// merchant_locations (v45). location_id a la même valeur que l'ancien
// merchant_id tant qu'une entité n'a qu'un seul point de vente, donc
// bag.merchant_id (toujours lu par BagCard/PublicView/FavoritesView) reste
// une clé valide pour .has() ici sans qu'il y ait besoin de les changer.
export async function getMyFavoriteMerchantIds(userId) {
  const { data, error } = await supabase.from("favorites").select("location_id").eq("user_id", userId);
  if (error) throw error;
  return new Set(data.map((f) => f.location_id));
}

export async function addFavorite(userId, locationId) {
  // merchant_id reste "not null" en base (pas encore retiré, voir v45) —
  // on l'écrit encore avec la même valeur que location_id le temps de la
  // migration de nettoyage, sinon l'insert échoue.
  const { error } = await supabase.from("favorites").insert({ user_id: userId, merchant_id: locationId, location_id: locationId });
  if (error) throw error;
}

export async function removeFavorite(userId, locationId) {
  const { error } = await supabase.from("favorites").delete().eq("user_id", userId).eq("location_id", locationId);
  if (error) throw error;
}

// Partagé entre PublicView et FavoritesView : suit les commerçants favoris de
// l'utilisateur connecté et expose un toggle optimiste.
export function useFavorites(user) {
  const [favoriteIds, setFavoriteIds] = useState(new Set());

  useEffect(() => {
    if (!user) {
      setFavoriteIds(new Set());
      return;
    }
    getMyFavoriteMerchantIds(user.id).then(setFavoriteIds);
  }, [user]);

  const toggleFavorite = useCallback(
    async (merchantId) => {
      if (!user) return;
      const isFav = favoriteIds.has(merchantId);
      setFavoriteIds((prev) => {
        const next = new Set(prev);
        isFav ? next.delete(merchantId) : next.add(merchantId);
        return next;
      });
      try {
        if (isFav) await removeFavorite(user.id, merchantId);
        else await addFavorite(user.id, merchantId);
      } catch {
        setFavoriteIds((prev) => {
          const next = new Set(prev);
          isFav ? next.add(merchantId) : next.delete(merchantId);
          return next;
        });
      }
    },
    [user, favoriteIds]
  );

  return { favoriteIds, toggleFavorite };
}
