// @ts-check — typage JS allégé (voir audit sécurité 2026-11-29, pas de TypeScript sur ce projet) : purement informatif pour l'éditeur, n'affecte ni le build Vite ni le comportement.
import { supabase } from "./supabase";

const STORAGE_KEY = "relief-referred-by";

// Lit ?ref=<id du parrain> depuis l'URL (lien partagé, voir
// InviteFriendsScreen.jsx) et le garde en localStorage — doit survivre à la
// fermeture de l'app avant connexion (l'ami n'a pas forcément de compte
// tout de suite), contrairement à un simple state React. Nettoie le
// paramètre d'URL comme les autres effets de ce type dans App.jsx (?legal=,
// ?view=).
export function captureReferralParam() {
  const params = new URLSearchParams(window.location.search);
  const ref = params.get("ref");
  if (ref) {
    localStorage.setItem(STORAGE_KEY, ref);
    const url = new URL(window.location.href);
    url.searchParams.delete("ref");
    window.history.replaceState({}, "", url);
  }
}

// Appelée à chaque connexion (voir App.jsx) — attache le parrain au compte
// si un lien a été capturé. La policy RLS "customers can set referred_by
// once" (schema-v48) refuse de toute façon un 2e changement ou
// l'auto-parrainage — ce garde-fou côté client évite juste l'appel réseau
// inutile dans le cas courant, la vraie protection reste côté base.
export async function claimReferral(userId) {
  const referredBy = localStorage.getItem(STORAGE_KEY);
  localStorage.removeItem(STORAGE_KEY);
  if (!referredBy || referredBy === userId) return;
  try {
    await supabase.from("customer_profiles").upsert({ id: userId, referred_by: referredBy });
  } catch {
    // Best-effort — un échec ici (réseau, policy RLS qui refuse un 2e
    // parrain) ne doit jamais perturber le reste de la connexion.
  }
}
