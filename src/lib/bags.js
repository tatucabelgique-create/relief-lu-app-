// @ts-check — typage JS allégé (voir audit sécurité 2026-11-29, pas de TypeScript sur ce projet) : purement informatif pour l'éditeur, n'affecte ni le build Vite ni le comportement.
import { supabase } from "./supabase";
import { resizeImageFile } from "./imageResize";

// Montre TOUT commerçant vérifié qui n'a pas de sachet en vente là, tout de
// suite — un tout nouveau partenaire qui n'a encore rien publié, aussi bien
// qu'un partenaire de longue date simplement épuisé/entre deux fournées.
// Donne une vue complète et toujours vivante du réseau de partenaires,
// grisée plutôt qu'absente, au lieu de ne montrer que les tout nouveaux
// (l'ancien comportement excluait à tort tout commerçant ayant déjà publié
// ne serait-ce qu'un sachet, même s'il n'en a plus aucun d'actif).
// Pas de "NOT EXISTS" simple côté client Supabase, donc on récupère les
// commerçants vérifiés puis on exclut ceux qui ont un sachet actif au sens
// de loadActiveBags() (même critère, à garder synchronisé).
export async function loadMerchantsWithoutActiveBag() {
  // Sans ce tri, Postgres renvoie les lignes dans un ordre non garanti —
  // au fur et à mesure que la liste grandit, un commerçant tout juste
  // signé pouvait atterrir n'importe où dedans plutôt qu'en tête, et
  // devenait invisible sans faire défiler le carousel jusqu'au bout.
  const { data: merchants, error: merchErr } = await supabase
    .from("merchants")
    .select("id, business_name, city, logo_url, banner_url, lat, lng")
    .eq("verified", true)
    .order("created_at", { ascending: false });
  if (merchErr) throw merchErr;
  if (!merchants?.length) return [];

  const { data: activeBagRows, error: bagErr } = await supabase
    .from("bags")
    .select("merchant_id")
    .eq("status", "active")
    .gt("quantity_left", 0)
    .gt("pickup_end", new Date().toISOString());
  if (bagErr) throw bagErr;
  const withActiveBag = new Set((activeBagRows ?? []).map((b) => b.merchant_id));

  const withoutActive = merchants.filter((m) => !withActiveBag.has(m.id));
  if (!withoutActive.length) return withoutActive;

  // Dernier panier publié (peu importe son statut — expiré, épuisé...) pour
  // chaque commerçant sans panier actif, façon TGTG : la carte grisée
  // affiche une vraie photo/un vrai prix plutôt qu'un simple logo, pour
  // donner un aperçu concret de ce que ce commerçant propose d'habitude.
  const { data: pastBags, error: pastErr } = await supabase
    .from("bags")
    .select("merchant_id, title, price_cents, original_price_cents, image_url, pickup_start")
    .in("merchant_id", withoutActive.map((m) => m.id))
    .order("created_at", { ascending: false });
  if (pastErr) throw pastErr;
  // Déjà trié du plus récent au plus ancien — le premier panier rencontré
  // pour un merchant_id donné est donc forcément le plus récent.
  const lastBagByMerchant = new Map();
  for (const b of pastBags ?? []) {
    if (!lastBagByMerchant.has(b.merchant_id)) lastBagByMerchant.set(b.merchant_id, b);
  }

  return withoutActive.map((m) => ({ ...m, lastBag: lastBagByMerchant.get(m.id) ?? null }));
}

export async function loadActiveBags() {
  // pickup_end dans le futur : un sachet dont le créneau de retrait est
  // dépassé n'a plus de sens à afficher/réserver, récurrent ou non — pour
  // un sachet récurrent, il redevient visible une fois reprogrammé par
  // refresh_recurring_bags() (tâche planifiée, voir schema-v9).
  const { data, error } = await supabase
    .from("bags")
    .select("*, merchants(business_name, address, city, lat, lng, logo_url, banner_url, waive_service_fee, cash_enabled)")
    .eq("status", "active")
    .gt("quantity_left", 0)
    .gt("pickup_end", new Date().toISOString())
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

// "Ils ont eu du succès aujourd'hui" façon TGTG : preuve sociale, sachets
// épuisés dont le créneau de retrait tombe aujourd'hui.
export async function loadSoldOutToday() {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date();
  endOfDay.setHours(23, 59, 59, 999);

  const { data, error } = await supabase
    .from("bags")
    .select("*, merchants(business_name, address, city, lat, lng, logo_url, banner_url, waive_service_fee, cash_enabled)")
    .eq("status", "sold_out")
    .gte("pickup_start", startOfDay.toISOString())
    .lte("pickup_start", endOfDay.toISOString())
    .order("created_at", { ascending: false })
    .limit(8);
  if (error) throw error;
  return data;
}

export async function loadMerchantBags(merchantId) {
  const { data, error } = await supabase
    .from("bags")
    .select("*")
    .eq("merchant_id", merchantId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function uploadBagPhoto(userId, file) {
  file = await resizeImageFile(file);
  const path = `${userId}/${Date.now()}-${file.name}`;
  const { error } = await supabase.storage.from("bag-photos").upload(path, file);
  if (error) throw error;
  return supabase.storage.from("bag-photos").getPublicUrl(path).data.publicUrl;
}

export async function publishBag(payload) {
  const { data, error } = await supabase.from("bags").insert(payload).select().single();
  if (error) throw error;
  return data;
}

export async function cancelBag(bagId) {
  // is_recurring doit tomber à false ici : sinon refresh_recurring_bags()
  // (tâche planifiée toutes les 15 min, voir schema-v9) republie quand même
  // ce sachet le lendemain — annuler ne serait alors jamais définitif pour
  // un sachet récurrent.
  const { error } = await supabase.from("bags").update({ status: "cancelled", is_recurring: false }).eq("id", bagId);
  if (error) throw error;
}

// Arrête la répétition sans annuler le sachet du jour — contrairement à
// cancelBag(), l'instance en cours reste active/réservable jusqu'à son
// créneau, elle ne sera juste pas reprogrammée par refresh_recurring_bags().
export async function stopRecurring(bagId) {
  const { error } = await supabase.from("bags").update({ is_recurring: false }).eq("id", bagId);
  if (error) throw error;
}

// Changer le prix d'un sachet déjà publié — volontairement réservé aux
// sachets sans aucune réservation (quantity_left === quantity_total, vérifié
// côté appelant dans MerchantBagRow.jsx). create-checkout-session lit le
// prix en direct depuis bags.price_cents au moment de payer plutôt que de se
// baser sur un instantané pris à la réservation — changer le prix d'un
// sachet déjà réservé par quelqu'un modifierait donc ce qu'il paie, d'où la
// restriction.
export async function updateBagPrice(bagId, priceCents) {
  const { error } = await supabase.from("bags").update({ price_cents: priceCents }).eq("id", bagId);
  if (error) throw error;
}
