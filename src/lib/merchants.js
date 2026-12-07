// @ts-check — typage JS allégé (voir audit sécurité 2026-11-29, pas de TypeScript sur ce projet) : purement informatif pour l'éditeur, n'affecte ni le build Vite ni le comportement.
import { supabase } from "./supabase";
import { resizeImageFile } from "./imageResize";

// Ne crée plus de fiche commerçant juste en visitant "Espace commerçant" —
// n'importe quel compte client qui jetait un œil sur cette section devenait
// silencieusement commerçant, ce qui mélangeait les deux rôles. La fiche
// n'existe désormais qu'une fois le formulaire d'inscription soumis
// (voir updateMerchantProfile, qui fait l'upsert).
export async function getMerchantOrNull(userId) {
  const { data, error } = await supabase.from("merchants").select("*").eq("id", userId).maybeSingle();
  if (error) throw error;
  return data;
}

// Une inscription est considérée complète une fois l'adresse renseignée —
// avant ça, le formulaire d'inscription s'affiche à la place du dashboard.
export function isRegistrationComplete(merchant) {
  return Boolean(merchant?.address);
}

// Crée la fiche commerçant au premier enregistrement, la met à jour ensuite —
// c'est le seul endroit qui crée une ligne dans "merchants".
export async function updateMerchantProfile(userId, profile) {
  const row = {
    id: userId,
    business_name: profile.business_name,
    address: profile.address,
    postal_code: profile.postal_code,
    city: profile.city,
    phone: profile.phone,
    registration_number: profile.registration_number,
    dynamic_pricing_threshold: profile.dynamic_pricing_threshold ?? null,
    // Dupliqué depuis auth.users (voir db/schema-v23-merchant-email.sql) —
    // nécessaire pour que l'écran admin (MerchantVerification.jsx) puisse
    // l'afficher, auth.users n'étant pas accessible via l'API publique.
    email: profile.email,
  };
  // lat/lng optionnels : seulement si le géocodage de l'adresse a réussi
  // (voir MerchantRegistrationForm) — sinon on ne touche pas aux coordonnées
  // existantes plutôt que de les écraser par du vide.
  if (profile.lat != null && profile.lng != null) {
    row.lat = profile.lat;
    row.lng = profile.lng;
  }
  const { error } = await supabase.from("merchants").upsert(row);
  if (error) throw error;
}

// Filet de rattrapage silencieux (voir MerchantDashboard) pour les
// commerçants dont le géocodage avait échoué à l'inscription — bug corrigé
// dans geolocation.js (préfixe "L-" envoyé à Nominatim, puis absence de
// filtre pays), mais qui laissait les commerçants déjà inscrits bloqués
// sans coordonnées. Mise à jour ciblée plutôt que updateMerchantProfile
// (qui exige tout le formulaire) pour ne toucher à rien d'autre.
export async function updateMerchantCoordinates(userId, lat, lng) {
  const { error } = await supabase.from("merchants").update({ lat, lng }).eq("id", userId);
  if (error) throw error;
}

// Admin uniquement (voir db/schema-v14-merchant-verification.sql : policy +
// trigger empêchant un commerçant de se vérifier lui-même). Renvoie tous
// les commerçants ayant terminé leur inscription (verified true ou false)
// pour permettre à l'admin d'approuver ou de suspendre — pas seulement
// les nouveaux, au cas où un commerçant déjà approuvé doive être refermé.
export async function listMerchants() {
  const { data, error } = await supabase
    .from("merchants")
    .select("*")
    .not("address", "is", null)
    .order("verified", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data;
}

export async function setMerchantVerified(merchantId, verified) {
  const { error } = await supabase.from("merchants").update({ verified }).eq("id", merchantId);
  if (error) throw error;
}

// Admin uniquement (policy "admin can update any merchant", schema-v14) —
// contrairement à updateMerchantProfile (upsert réservé à l'auto-édition du
// commerçant), ceci fait un update ciblé sur une fiche existante et couvre
// aussi les champs que le commerçant ne peut pas éditer lui-même
// (commission_rate, waive_service_fee, stripe_fee_cents). "verified" reste
// exclu : il a son propre flux dédié (setMerchantVerified) protégé par trigger.
export async function updateMerchantAsAdmin(merchantId, patch) {
  const row = {
    business_name: patch.business_name,
    address: patch.address,
    postal_code: patch.postal_code,
    city: patch.city,
    phone: patch.phone,
    registration_number: patch.registration_number,
    email: patch.email,
    commission_rate: patch.commission_rate,
    waive_service_fee: patch.waive_service_fee,
    stripe_fee_cents: patch.stripe_fee_cents,
    cash_enabled: patch.cash_enabled,
    dynamic_pricing_threshold: patch.dynamic_pricing_threshold,
  };
  const { error } = await supabase.from("merchants").update(row).eq("id", merchantId);
  if (error) throw error;
}

// Réutilise le bucket "bag-photos" (déjà public, déjà autorisé en écriture
// pour les commerçants connectés) plutôt que d'en créer un dédié.
export async function uploadMerchantLogo(userId, file) {
  file = await resizeImageFile(file, { maxDimension: 512, keepTransparency: true });
  const path = `${userId}/logo-${Date.now()}-${file.name}`;
  const { error } = await supabase.storage.from("bag-photos").upload(path, file);
  if (error) throw error;
  const logo_url = supabase.storage.from("bag-photos").getPublicUrl(path).data.publicUrl;
  const { error: updateError } = await supabase.from("merchants").update({ logo_url }).eq("id", userId);
  if (updateError) throw updateError;
  return logo_url;
}

// Photo de fond par défaut des sachets de ce commerçant — uploadée une
// seule fois ici plutôt qu'à chaque création de sachet (voir
// schema-v27-merchant-banner.sql et BagCard.jsx qui l'utilise en repli
// quand bag.image_url est vide).
export async function uploadMerchantBanner(userId, file) {
  file = await resizeImageFile(file);
  const path = `${userId}/banner-${Date.now()}-${file.name}`;
  const { error } = await supabase.storage.from("bag-photos").upload(path, file);
  if (error) throw error;
  const banner_url = supabase.storage.from("bag-photos").getPublicUrl(path).data.publicUrl;
  const { error: updateError } = await supabase.from("merchants").update({ banner_url }).eq("id", userId);
  if (updateError) throw updateError;
  return banner_url;
}
