// @ts-check — typage JS allégé (voir audit sécurité 2026-11-29, pas de TypeScript sur ce projet) : purement informatif pour l'éditeur, n'affecte ni le build Vite ni le comportement.
import { supabase } from "./supabase";

// Ne crée plus de fiche commerçant juste en visitant "Espace commerçant" —
// n'importe quel compte client qui jetait un œil sur cette section devenait
// silencieusement commerçant, ce qui mélangeait les deux rôles. La fiche
// n'existe désormais qu'une fois le formulaire d'inscription soumis
// (voir updateMerchantProfile, qui fait l'upsert).
//
// Depuis v45 (merchant_locations) : adresse/ville/lat/lng/logo/bannière/
// téléphone vivent sur le point de vente, pas sur l'entité. Tant qu'une
// entité n'a qu'un seul point de vente (le cas de tout le monde
// aujourd'hui), on fusionne les deux ici pour que le reste de l'app
// continue de lire merchant.address/lat/lng/... exactement comme avant —
// aucun appelant (MerchantDashboard, MerchantRegistrationForm, isRegistrationComplete...)
// n'a besoin de changer pour cette étape. `locationId` est ajouté pour les
// futurs appels qui devront cibler un point de vente précis (Phase 3).
export async function getMerchantOrNull(userId) {
  const { data: merchant, error } = await supabase.from("merchants").select("*").eq("id", userId).maybeSingle();
  if (error) throw error;
  if (!merchant) return null;
  const { data: locations, error: locErr } = await supabase
    .from("merchant_locations")
    .select("*")
    .eq("merchant_id", userId)
    .order("created_at", { ascending: true });
  if (locErr) throw locErr;
  const primary = locations?.[0] ?? null;
  if (!primary) return merchant;
  return {
    ...merchant,
    locationId: primary.id,
    address: primary.address,
    postal_code: primary.postal_code,
    city: primary.city,
    lat: primary.lat,
    lng: primary.lng,
    logo_url: primary.logo_url,
    banner_url: primary.banner_url,
    phone: primary.phone,
  };
}

// Une inscription est considérée complète une fois l'adresse renseignée —
// avant ça, le formulaire d'inscription s'affiche à la place du dashboard.
export function isRegistrationComplete(merchant) {
  return Boolean(merchant?.address);
}

// Trouve le point de vente existant d'une entité (un seul tant que la
// Phase 3 — "ajouter un point de vente" — n'est pas construite).
async function getPrimaryLocation(merchantId) {
  const { data, error } = await supabase
    .from("merchant_locations")
    .select("id")
    .eq("merchant_id", merchantId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

// Crée la fiche commerçant au premier enregistrement, la met à jour ensuite —
// c'est le seul endroit qui crée une ligne dans "merchants" ET dans
// "merchant_locations" (v45). Écrit maintenant dans les deux tables : les
// champs entité (nom légal, n° d'enregistrement, email, seuil de prix
// dynamique) sur merchants, les champs du point de vente (adresse,
// coordonnées, téléphone) sur merchant_locations — business_name est
// dupliqué sur les deux (nom légal de l'entité = nom affiché du point de
// vente tant qu'il n'y en a qu'un seul).
export async function updateMerchantProfile(userId, profile) {
  const entityRow = {
    id: userId,
    business_name: profile.business_name,
    registration_number: profile.registration_number,
    dynamic_pricing_threshold: profile.dynamic_pricing_threshold ?? null,
    // Dupliqué depuis auth.users (voir db/schema-v23-merchant-email.sql) —
    // nécessaire pour que l'écran admin (MerchantVerification.jsx) puisse
    // l'afficher, auth.users n'étant pas accessible via l'API publique.
    email: profile.email,
  };
  const { error: entityError } = await supabase.from("merchants").upsert(entityRow);
  if (entityError) throw entityError;

  const locationRow = {
    merchant_id: userId,
    business_name: profile.business_name,
    address: profile.address,
    postal_code: profile.postal_code,
    city: profile.city,
    phone: profile.phone,
  };
  // lat/lng optionnels : seulement si le géocodage de l'adresse a réussi
  // (voir MerchantRegistrationForm) — sinon on ne touche pas aux coordonnées
  // existantes plutôt que de les écraser par du vide.
  if (profile.lat != null && profile.lng != null) {
    locationRow.lat = profile.lat;
    locationRow.lng = profile.lng;
  }
  const existing = await getPrimaryLocation(userId);
  if (existing) {
    const { error } = await supabase.from("merchant_locations").update(locationRow).eq("id", existing.id);
    if (error) throw error;
  } else {
    // Même id que l'entité pour le tout premier point de vente — cohérent
    // avec le backfill de la migration v45.
    const { error } = await supabase.from("merchant_locations").insert({ id: userId, ...locationRow });
    if (error) throw error;
  }
}

// Filet de rattrapage silencieux (voir MerchantDashboard) pour les
// commerçants dont le géocodage avait échoué à l'inscription — bug corrigé
// dans geolocation.js (préfixe "L-" envoyé à Nominatim, puis absence de
// filtre pays), mais qui laissait les commerçants déjà inscrits bloqués
// sans coordonnées. Mise à jour ciblée plutôt que updateMerchantProfile
// (qui exige tout le formulaire) pour ne toucher à rien d'autre. Les
// coordonnées vivent désormais sur merchant_locations (v45).
export async function updateMerchantCoordinates(userId, lat, lng) {
  const existing = await getPrimaryLocation(userId);
  if (!existing) return;
  const { error } = await supabase.from("merchant_locations").update({ lat, lng }).eq("id", existing.id);
  if (error) throw error;
}

// Admin uniquement (voir db/schema-v14-merchant-verification.sql : policy +
// trigger empêchant un commerçant de se vérifier lui-même). Renvoie tous
// les commerçants ayant terminé leur inscription (verified true ou false)
// pour permettre à l'admin d'approuver ou de suspendre — pas seulement
// les nouveaux, au cas où un commerçant déjà approuvé doive être refermé.
// Depuis v45 : "inscription terminée" = au moins un point de vente créé
// (remplace l'ancien filtre sur merchants.address, qui ne reflète plus
// l'adresse réelle une fois updateMerchantProfile redirigé vers
// merchant_locations) ; fusionne le point de vente principal comme
// getMerchantOrNull pour que MerchantVerification/EditMerchantModal
// continuent de lire merchant.address/lat/lng/... sans changement.
export async function listMerchants() {
  const { data: merchants, error } = await supabase
    .from("merchants")
    .select("*, merchant_locations(id, address, postal_code, city, lat, lng, logo_url, banner_url, phone, business_name)")
    .order("verified", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (merchants || [])
    .map((m) => {
      const { merchant_locations, ...entity } = m;
      const primary = merchant_locations?.[0];
      if (!primary) return null;
      return {
        ...entity,
        locationId: primary.id,
        address: primary.address,
        postal_code: primary.postal_code,
        city: primary.city,
        lat: primary.lat,
        lng: primary.lng,
        logo_url: primary.logo_url,
        banner_url: primary.banner_url,
        phone: primary.phone,
      };
    })
    .filter(Boolean);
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
// Depuis v45 : les champs du point de vente (adresse, téléphone...) partent
// sur merchant_locations, le reste (financier/légal) reste sur merchants —
// la policy "admin can update any location" (schema-v45) couvre le premier
// update, le trigger merchants_protect_financial_terms (v41) le second.
export async function updateMerchantAsAdmin(merchantId, patch) {
  const entityRow = {
    registration_number: patch.registration_number,
    email: patch.email,
    commission_rate: patch.commission_rate,
    waive_service_fee: patch.waive_service_fee,
    stripe_fee_cents: patch.stripe_fee_cents,
    cash_enabled: patch.cash_enabled,
    dynamic_pricing_threshold: patch.dynamic_pricing_threshold,
  };
  const { error } = await supabase.from("merchants").update(entityRow).eq("id", merchantId);
  if (error) throw error;

  const locationRow = {
    business_name: patch.business_name,
    address: patch.address,
    postal_code: patch.postal_code,
    city: patch.city,
    phone: patch.phone,
  };
  const existing = await getPrimaryLocation(merchantId);
  if (existing) {
    const { error: locError } = await supabase.from("merchant_locations").update(locationRow).eq("id", existing.id);
    if (locError) throw locError;
  }
}

// Réutilise le bucket "bag-photos" (déjà public, déjà autorisé en écriture
// pour les commerçants connectés) plutôt que d'en créer un dédié. Le
// chemin de stockage reste indexé sur userId (policy RLS storage.objects,
// inchangée — voir schema-v41) ; seule la ligne mise à jour en base change
// de table (merchant_locations, v45).
export async function uploadMerchantLogo(userId, file) {
  const path = `${userId}/logo-${Date.now()}-${file.name}`;
  const { error } = await supabase.storage.from("bag-photos").upload(path, file);
  if (error) throw error;
  const logo_url = supabase.storage.from("bag-photos").getPublicUrl(path).data.publicUrl;
  const existing = await getPrimaryLocation(userId);
  if (existing) {
    const { error: updateError } = await supabase.from("merchant_locations").update({ logo_url }).eq("id", existing.id);
    if (updateError) throw updateError;
  }
  return logo_url;
}

// Photo de fond par défaut des sachets de ce commerçant — uploadée une
// seule fois ici plutôt qu'à chaque création de sachet (voir
// schema-v27-merchant-banner.sql et BagCard.jsx qui l'utilise en repli
// quand bag.image_url est vide).
export async function uploadMerchantBanner(userId, file) {
  const path = `${userId}/banner-${Date.now()}-${file.name}`;
  const { error } = await supabase.storage.from("bag-photos").upload(path, file);
  if (error) throw error;
  const banner_url = supabase.storage.from("bag-photos").getPublicUrl(path).data.publicUrl;
  const existing = await getPrimaryLocation(userId);
  if (existing) {
    const { error: updateError } = await supabase.from("merchant_locations").update({ banner_url }).eq("id", existing.id);
    if (updateError) throw updateError;
  }
  return banner_url;
}

// Phase 3 (plusieurs points de vente sous une seule entité) — liste tous
// les points de vente d'un commerçant, pour le sélecteur du tableau de
// bord. Trié par ancienneté : le premier reste toujours le "principal"
// (celui que getPrimaryLocation/getMerchantOrNull choisissent par défaut).
export async function getMerchantLocations(merchantId) {
  const { data, error } = await supabase
    .from("merchant_locations")
    .select("*")
    .eq("merchant_id", merchantId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data;
}

// Ajoute un 2e (ou 3e...) point de vente sous une entité déjà inscrite et
// vérifiée — contrairement à updateMerchantProfile (qui modifie toujours
// le point de vente existant), ceci en crée toujours un nouveau. Le
// géocodage (si l'appelant le fournit) suit le même format que
// updateMerchantProfile.
export async function createLocation(merchantId, location) {
  const row = {
    merchant_id: merchantId,
    business_name: location.business_name,
    address: location.address,
    postal_code: location.postal_code,
    city: location.city,
    phone: location.phone,
  };
  if (location.lat != null && location.lng != null) {
    row.lat = location.lat;
    row.lng = location.lng;
  }
  const { data, error } = await supabase.from("merchant_locations").insert(row).select().single();
  if (error) throw error;
  return data;
}
