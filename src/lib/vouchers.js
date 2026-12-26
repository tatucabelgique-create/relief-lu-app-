// @ts-check — typage JS allégé (voir audit sécurité 2026-11-29, pas de TypeScript sur ce projet) : purement informatif pour l'éditeur, n'affecte ni le build Vite ni le comportement.
import { supabase } from "./supabase";

// Couvert par la policy RLS "customers can read their own vouchers"
// (schema-v48) — jamais de insert/update/delete côté client, un bon ne se
// crée/consomme que par le trigger d'octroi ou create-checkout-session.
export async function getMyVouchers(userId) {
  const { data, error } = await supabase
    .from("vouchers")
    .select("id, amount_cents, status, created_at, redeemed_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}
