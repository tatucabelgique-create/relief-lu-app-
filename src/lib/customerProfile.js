// @ts-check — typage JS allégé (voir audit sécurité 2026-11-29, pas de TypeScript sur ce projet) : purement informatif pour l'éditeur, n'affecte ni le build Vite ni le comportement.
import { supabase } from "./supabase";

// customer_profiles existe depuis le parrainage (schema-v48) — étendue en
// v50 avec les champs "Informations personnelles" de l'écran Détails du
// compte. Une ligne peut ne pas encore exister (jamais modifiée) : on
// renvoie alors un objet vide plutôt que null, pour que l'écran n'ait pas à
// distinguer "pas encore de ligne" de "ligne avec champs vides".
export async function getMyProfile(userId) {
  const { data, error } = await supabase
    .from("customer_profiles")
    .select("full_name, phone, country, gender, dietary_preferences, birth_date")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  return data || {};
}

// upsert plutôt que update : couvre aussi bien le cas où customer_profiles
// n'a pas encore de ligne (1re modification jamais faite, aucun parrainage
// non plus) que le cas où elle existe déjà — policy RLS "customers can
// create their own profile" (v48, insert) ou "customers can update their
// own profile fields" (v50, update) selon le cas, referred_by/
// referral_voucher_granted protégés par trigger quoi qu'il arrive.
export async function updateMyProfile(userId, patch) {
  const { error } = await supabase.from("customer_profiles").upsert({ id: userId, ...patch });
  if (error) throw error;
}
