// @ts-check — typage JS allégé (voir audit sécurité 2026-11-29, pas de TypeScript sur ce projet) : purement informatif pour l'éditeur, n'affecte ni le build Vite ni le comportement.
import { supabase } from "./supabase";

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
  // Interroge merchant_locations (v45) plutôt que merchants directement —
  // adresse/ville/logo/bannière/lat/lng ont déménagé là-bas (un commerçant
  // peut désormais avoir plusieurs points de vente). "verified" reste sur
  // merchants (entité) : merchants!inner(...) exige la jointure pour
  // pouvoir filtrer dessus. Le tri se fait sur la date de création de
  // l'ENTITÉ (merchants.created_at), pas sur celle du point de vente — tous
  // les points de vente existants ont été backfillés au même instant lors
  // de la migration v45, donc trier sur leur propre created_at aurait
  // perdu l'ordre d'inscription que ce commentaire explique être important.
  const { data: locations, error: locErr } = await supabase
    .from("merchant_locations")
    .select("id, business_name, city, logo_url, banner_url, lat, lng, merchants!inner(verified, created_at)")
    .eq("merchants.verified", true)
    .order("created_at", { foreignTable: "merchants", ascending: false });
  if (locErr) throw locErr;
  if (!locations?.length) return [];

  const { data: activeBagRows, error: bagErr } = await supabase
    .from("bags")
    .select("location_id")
    .eq("status", "active")
    .gt("quantity_left", 0)
    .gt("pickup_end", new Date().toISOString());
  if (bagErr) throw bagErr;
  const withActiveBag = new Set((activeBagRows ?? []).map((b) => b.location_id));

  const withoutActive = locations.filter((m) => !withActiveBag.has(m.id)).map(({ merchants, ...rest }) => rest);
  if (!withoutActive.length) return withoutActive;

  // Dernier panier publié (peu importe son statut — expiré, épuisé...) pour
  // chaque commerçant sans panier actif, façon TGTG : la carte grisée
  // affiche une vraie photo/un vrai prix plutôt qu'un simple logo, pour
  // donner un aperçu concret de ce que ce commerçant propose d'habitude.
  const { data: pastBags, error: pastErr } = await supabase
    .from("bags")
    .select("location_id, title, price_cents, original_price_cents, image_url")
    .in("location_id", withoutActive.map((m) => m.id))
    .order("created_at", { ascending: false });
  if (pastErr) throw pastErr;
  // Déjà trié du plus récent au plus ancien — le premier panier rencontré
  // pour un location_id donné est donc forcément le plus récent.
  const lastBagByLocation = new Map();
  for (const b of pastBags ?? []) {
    if (!lastBagByLocation.has(b.location_id)) lastBagByLocation.set(b.location_id, b);
  }

  return withoutActive.map((m) => ({ ...m, lastBag: lastBagByLocation.get(m.id) ?? null }));
}

// Remet en forme le résultat d'une jointure bags→merchant_locations(→merchants)
// pour que le reste de l'app continue de lire bag.merchants.xxx exactement
// comme avant (v45) — MapView/BagCard/BagDetail/PublicView/FavoritesView/
// MerchantProfile n'ont donc rien à changer à cette étape.
function reshapeBagMerchant(bag) {
  const { merchant_locations, ...rest } = bag;
  if (!merchant_locations) return { ...rest, merchants: null };
  const { merchants: entity, ...locationFields } = merchant_locations;
  return { ...rest, merchants: { ...locationFields, ...(entity || {}) } };
}

export async function loadActiveBags() {
  // pickup_end dans le futur : un sachet dont le créneau de retrait est
  // dépassé n'a plus de sens à afficher/réserver, récurrent ou non — pour
  // un sachet récurrent, il redevient visible une fois reprogrammé par
  // refresh_recurring_bags() (tâche planifiée, voir schema-v9).
  const { data, error } = await supabase
    .from("bags")
    .select("*, merchant_locations(business_name, address, city, lat, lng, logo_url, banner_url, merchants(waive_service_fee, cash_enabled))")
    .eq("status", "active")
    .gt("quantity_left", 0)
    .gt("pickup_end", new Date().toISOString())
    .order("created_at", { ascending: false });
  if (error) throw error;
  return (data || []).map(reshapeBagMerchant);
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
    .select("*, merchant_locations(business_name, address, city, lat, lng, logo_url, banner_url, merchants(waive_service_fee, cash_enabled))")
    .eq("status", "sold_out")
    .gte("pickup_start", startOfDay.toISOString())
    .lte("pickup_start", endOfDay.toISOString())
    .order("created_at", { ascending: false })
    .limit(8);
  if (error) throw error;
  return (data || []).map(reshapeBagMerchant);
}

// Paniers d'UN SEUL point de vente (pas de toute l'entité) — Phase 3 : un
// commerçant avec plusieurs adresses gère chacune séparément (quels
// paniers, lesquels publier), contrairement aux statistiques/au seuil de
// prix dynamique qui restent agrégés au niveau entité (merchantStats.js,
// inchangé, toujours filtré sur bags.merchant_id qui reste l'entité quel
// que soit le point de vente ayant publié le panier).
export async function loadMerchantBags(locationId) {
  const { data, error } = await supabase
    .from("bags")
    .select("*")
    .eq("location_id", locationId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function uploadBagPhoto(userId, file) {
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
