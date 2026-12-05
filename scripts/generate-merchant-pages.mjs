// Génère une page statique indexable par commerçant vérifié, sur le modèle
// de la stratégie SEO programmatique de TGTG (une page crawlable par
// commerçant/sachet, plutôt qu'une seule page d'accueil dans le sitemap).
// Tourne après `vite build` (voir "build" dans package.json) : le SPA React
// ne peut pas être crawlé de façon fiable, ces pages le sont par
// construction (HTML statique généré ici, pas de JS nécessaire pour lire
// le contenu).
import { createClient } from "@supabase/supabase-js";
import QRCode from "qrcode";
import { WebSocket } from "ws";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { displayPriceCents } from "../src/lib/pricing.js";
import { slugify } from "../src/lib/slugify.js";

// supabase-js initialise toujours un client Realtime (WebSocket) même pour
// une simple requête ponctuelle, et Node 20 (utilisé par le workflow de
// déploiement) n'a pas de WebSocket global natif — contrairement à Node 22.
// Sans ce polyfill, createClient() plante immédiatement en CI.
if (!globalThis.WebSocket) globalThis.WebSocket = WebSocket;

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST = resolve(__dirname, "..", "dist");
const SITE = "https://relief.lu";

const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY;

function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Mêmes libellés que merchant.category.* dans src/lib/i18n.jsx (FR) — cette
// page statique n'a qu'une seule langue, pas besoin du système i18n complet.
const CATEGORY_LABELS = {
  boulangerie: "Boulangerie",
  restaurant: "Repas",
  plats_prepares: "Plats préparés",
  sushi: "Poké bowls & sushis",
  sandwichs: "Sandwichs & salades",
  epicerie: "Épicerie",
  snack: "Snack sucré/salé",
  traiteur: "Traiteur / cantine",
  supermarche: "Supermarché",
  autre: "Autre",
};

function formatPrice(cents) {
  return `${(cents / 100).toFixed(2).replace(".", ",")} €`;
}

function formatNumber(n) {
  return new Intl.NumberFormat("fr-FR").format(n);
}

// Derive un nom d'affichage lisible depuis le slug admin (ex. "golden-bean"
// -> "Golden Bean") plutot que d'ajouter une colonne brand_name separee --
// l'admin choisit deja le slug (schema-v43), autant qu'il lui suffise aussi
// pour l'affichage. Suffisant pour des noms propres simples comme
// "Golden Bean" ou "Paul" ; a revoir si un nom plus complexe l'exige un jour.
function brandDisplayName(brandSlug) {
  return brandSlug
    .split("-")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

// Meme paragraphe type TGTG (voir audit SEO 2026-11-29) que sur les pages
// commercant individuelles, mais generique pour une enseigne plutot qu'un
// emplacement precis -- reutilise tel quel sur la page marque.
function tgtgStyleIntro(name) {
  return `
        <p>${name} est partenaire de RELIEF.LU – l'une des dizaines d'enseignes engagées pour qu'aucun bon produit ne soit gaspillé.</p>
        <p>Chaque jour, ${name} se retrouve avec plus que ce qu'il vend. Plutôt que de laisser de bons produits invendus, ils les proposent sur RELIEF.LU à une fraction du prix habituel.</p>
        <p>Bonne qualité. Bon prix. Rien de gaspillé.</p>
        <p>Retrouve ${name} sur RELIEF.LU près de chez toi – et tire le meilleur de ce qui est déjà là.</p>`;
}

// Chiffres reels (voir src/lib/impact.js -- meme calcul, duplique ici car ce
// script n'est pas un module ES importable par l'app). Affiches sur chaque
// page (commercant et marque) : du contenu chiffre vrai et substantiel,
// jamais invente, qui ne depend pas du stock du jour d'un commercant
// precis -- utile a la fois pour la credibilite et contre le classement
// "soft 404" (contenu juge trop fin) rencontre lors du premier test.
const CO2_KG_PER_BAG = 2.5;
function renderImpactStats(bagsSaved) {
  // Masqué à 0 plutôt qu'affiché à 0 (décision de Giovanni, 2026-11-29) :
  // "0 repas sauvés" donne l'impression inverse de celle recherchée (pas
  // rassurant, voire inquiétant) — ce bloc apparaîtra tout seul, sans
  // changement de code, dès que de vraies réservations existeront.
  if (bagsSaved <= 0) return "";
  const co2 = Math.round(bagsSaved * CO2_KG_PER_BAG);
  return `
        <div class="impact-stats">
          <span>CO₂ économisé : <b>${formatNumber(co2)} kg</b></span>
          <span>Repas sauvés : <b>${formatNumber(bagsSaved)}</b></span>
        </div>`;
}

// `bag` : le sachet actif le plus récent de ce commerçant (ou null si aucun,
// cf. main()). `rating` : { avg, count } agrégé depuis `reviews`, ou null si
// ce commerçant n'a encore aucun avis.
function renderOfferBlock(bag, rating, waiveServiceFee) {
  const ratingHtml = rating && rating.count > 0
    ? `<div class="rating">★ ${rating.avg.toFixed(1)} <span>(${rating.count} avis)</span></div>`
    : "";

  if (!bag) {
    return `
    <div class="offer offer-empty">
      <p class="offer-empty-msg">Épuisé pour le moment — vérifiez à nouveau plus tard.</p>
      ${ratingHtml}
    </div>`;
  }

  const hasDiscount = bag.original_price_cents && bag.original_price_cents > bag.price_cents;
  const discountPct = hasDiscount ? Math.round((1 - bag.price_cents / bag.original_price_cents) * 100) : null;
  const categoryLabel = CATEGORY_LABELS[bag.category] || CATEGORY_LABELS.autre;

  const dietTags = [bag.vegetarian && "Végétarien", bag.vegan && "Végan"].filter(Boolean);
  const dietHtml = dietTags.length
    ? `<div class="diet-tags">${dietTags.map((tag) => `<span class="diet-tag">${tag}</span>`).join("")}</div>`
    : "";

  // Même texte que bagDetail.packaging.info* (src/lib/i18n.jsx) — reformulé
  // au "vous" pour coller au reste de cette page statique (le reste de
  // l'app tutoie, voir BagDetail.jsx, mais cette page vouvoie déjà).
  let packagingText;
  if (bag.container_provided && bag.bag_provided) packagingText = "Le commerçant fournit le contenant et le sac.";
  else if (bag.container_provided) packagingText = "Le commerçant fournit le contenant. Apportez votre sac.";
  else if (bag.bag_provided) packagingText = "Le commerçant fournit le sac. Apportez votre contenant.";
  else packagingText = "Apportez votre propre contenant et votre sac.";

  // "Ingrédients & Allergènes" est un texte générique fixe côté app (pas de
  // donnée par sachet, voir BagDetail.jsx/schema-v6) — même principe ici,
  // affiché derrière un lien plutôt qu'en permanence pour ne pas surcharger
  // la page.
  const allergensText =
    "On ne peut jamais dire à l'avance ce que contiendra exactement un panier surprise — le commerçant le remplit avec ses invendus du jour. Pour toute question sur les allergènes ou la composition, demandez directement au commerçant lors du retrait.";

  return `
    <div class="offer">
      <span class="offer-category">${escapeHtml(categoryLabel)}</span>
      ${dietHtml}
      <p class="offer-title">${escapeHtml(bag.title)}</p>
      <div class="offer-price">
        ${hasDiscount ? `<span class="price-old">${formatPrice(bag.original_price_cents)}</span>` : ""}
        <span class="price-new">${formatPrice(displayPriceCents(bag.price_cents, waiveServiceFee))}</span>
        ${discountPct ? `<span class="discount-badge">-${discountPct}%</span>` : ""}
      </div>
      ${ratingHtml}
      <p class="practical-info">📦 ${escapeHtml(packagingText)}</p>
      <details class="allergens">
        <summary>Ingrédients &amp; allergènes</summary>
        <p>${escapeHtml(allergensText)}</p>
      </details>
    </div>`;
}

function renderPage(merchant, slug, bag, rating, qrSvg, bagsSaved, brandLink) {
  const name = escapeHtml(merchant.business_name);
  const city = escapeHtml(merchant.city || "");
  const address = escapeHtml([merchant.address, merchant.city].filter(Boolean).join(", "));
  const title = `${merchant.business_name}${city ? " — " + city : ""} | relief.lu`;
  const description = `Découvrez les invendus à prix réduit de ${merchant.business_name}${city ? " à " + city : ""} sur relief.lu, la plateforme anti-gaspillage alimentaire luxembourgeoise.`;
  const url = `${SITE}/commercant/${slug}/`;
  const appUrl = `${SITE}/app.html?merchant=${merchant.id}`;

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: merchant.business_name,
    url,
    ...(merchant.address && { address: { "@type": "PostalAddress", streetAddress: merchant.address, addressLocality: merchant.city || "", addressCountry: "LU" } }),
    ...(merchant.lat != null && merchant.lng != null && { geo: { "@type": "GeoCoordinates", latitude: merchant.lat, longitude: merchant.lng } }),
    ...(merchant.logo_url && { image: merchant.logo_url }),
    ...(rating && rating.count > 0 && { aggregateRating: { "@type": "AggregateRating", ratingValue: rating.avg.toFixed(1), reviewCount: rating.count } }),
  };

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="relief.lu">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${url}">
<link rel="icon" href="/icon-192.png">
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
<style>
  :root{--navy:#16232C;--navy-2:#1E313D;--paper:#EFE6D3;--paper-dim:#B7AB8C;--honey:#E8A33D;}
  *{box-sizing:border-box;}
  body{margin:0;background:var(--navy);color:var(--paper);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}
  .wrap{max-width:1040px;margin:0 auto;padding:48px 24px;}
  .logo{display:flex;align-items:center;gap:12px;margin-bottom:40px;}
  .logo img{width:36px;height:36px;border-radius:10px;}
  .logo b{font-size:20px;}
  h1{font-size:32px;line-height:1.2;margin:0 0 12px;}
  .addr{color:var(--paper-dim);font-size:17px;margin:0 0 28px;}
  p{font-size:17px;line-height:1.6;color:var(--paper-dim);}
  .cta{display:block;text-align:center;margin-top:20px;background:var(--honey);color:var(--navy);font-weight:700;text-decoration:none;padding:16px 28px;border-radius:100px;}
  /* Même structure deux colonnes que la page commerçant de Too Good To Go :
     contenu principal à gauche, bloc QR fixe à droite — pas empilés l'un
     sous l'autre. Pensé pour un affichage sur tablette/écran en boutique
     (le client scanne depuis son propre téléphone), donc une seule colonne
     en dessous de 860px où il n'y a plus la place pour les deux. */
  .layout{display:grid;grid-template-columns:1fr 320px;gap:40px;align-items:start;}
  .side{position:sticky;top:24px;}
  @media (max-width: 860px){
    .layout{display:block;}
    .side{position:static;margin-top:32px;}
  }
  .back{display:inline-block;margin-top:40px;color:var(--paper-dim);text-decoration:none;font-size:15px;}
  .offer{margin-top:28px;padding:20px 24px;border:1px solid var(--navy-2);border-radius:16px;background:var(--navy-2);}
  .offer-category{display:inline-block;font-size:13px;font-weight:700;letter-spacing:.02em;text-transform:uppercase;color:var(--honey);}
  .offer-title{margin:6px 0 14px;font-size:19px;font-weight:700;color:var(--paper);}
  .offer-price{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;}
  .price-old{color:var(--paper-dim);text-decoration:line-through;font-size:16px;}
  .price-new{color:var(--paper);font-size:24px;font-weight:700;}
  .discount-badge{background:var(--honey);color:var(--navy);font-weight:700;font-size:13px;padding:3px 10px;border-radius:100px;}
  .offer-empty-msg{margin:0;color:var(--paper-dim);font-size:16px;}
  .rating{margin-top:14px;color:var(--honey);font-weight:700;font-size:15px;}
  .rating span{color:var(--paper-dim);font-weight:400;}
  .diet-tags{display:inline-flex;gap:6px;margin-left:8px;}
  .diet-tag{font-size:12px;font-weight:700;color:var(--navy);background:var(--paper-dim);padding:2px 8px;border-radius:100px;}
  .practical-info{margin:14px 0 0;font-size:15px;color:var(--paper-dim);}
  .allergens{margin-top:12px;}
  .allergens summary{cursor:pointer;color:var(--paper);font-size:15px;font-weight:700;text-decoration:underline;}
  .allergens p{margin:10px 0 0;font-size:15px;}
  .qr-card{display:flex;flex-direction:column;align-items:center;text-align:center;gap:16px;padding:28px 20px;border-radius:16px;background:#FFFFFF;}
  .qr-card svg{display:block;width:180px;height:180px;}
  .qr-label{margin:0;color:var(--navy);font-size:15px;font-weight:700;line-height:1.4;}
  .impact-stats{display:flex;gap:24px;flex-wrap:wrap;margin:20px 0;padding:16px 20px;border-radius:12px;background:var(--navy-2);font-size:15px;}
  .impact-stats b{color:var(--paper);}
  .brand-list{display:flex;flex-direction:column;gap:0;margin-top:8px;}
  .brand-list a{display:flex;justify-content:space-between;align-items:center;padding:14px 0;border-top:1px solid var(--navy-2);color:var(--paper);text-decoration:none;font-size:17px;font-weight:600;}
  .brand-list a:last-child{border-bottom:1px solid var(--navy-2);}
  .brand-list a span{color:var(--paper-dim);font-weight:400;font-size:15px;}
</style>
</head>
<body>
  <div class="wrap">
    <div class="logo"><img src="/icon-192.png" alt=""><b>relief.lu</b></div>
    <div class="layout">
      <div class="main">
        <h1>${name}</h1>
        ${address ? `<p class="addr">${address}</p>` : ""}
        <!-- Texte volontairement substantiel et independant du stock du jour,
             et stats d'impact reelles (voir audit SEO 2026-11-29 et
             renderImpactStats plus haut) -- l'ancienne version n'etait
             qu'une seule phrase generique, identique sur toutes les pages
             commercant a la seule difference du nom, ce qui avait fait
             classer une page test en "soft 404" par Google (contenu juge
             trop fin/duplique), alors meme que la page repondait
             normalement (200, pas de noindex). Ce bloc reste affiche qu'il
             y ait un panier actif ou non. Tutoie (contrairement au reste de
             cette page, en "vous") -- decision explicite de Giovanni pour
             cette page precise. -->
        ${tgtgStyleIntro(name)}
        ${renderImpactStats(bagsSaved)}
                ${renderOfferBlock(bag, rating, merchant.waive_service_fee)}
        <a class="back" href="${SITE}/app.html" rel="nofollow">← Tous les commerçants relief.lu</a>
        ${brandLink ? `<a class="back" href="${brandLink.url}">Voir tous les ${brandLink.name} →</a>` : ""}
      </div>
      <div class="side">
        <div class="qr-card">
          ${qrSvg}
          <p class="qr-label">Scannez pour réserver sur votre mobile</p>
        </div>
        <a class="cta" href="${appUrl}" rel="nofollow">Voir les paniers disponibles →</a>
      </div>
    </div>
  </div>
</body>
</html>`;
}

// Page "enseigne" (facon TGTG /partners/paul) : generee uniquement pour les
// marques ayant au moins 2 emplacements relief.lu (sinon redondante avec la
// page du seul emplacement, voir discussion 2026-11-29 -- Golden Bean en est
// le premier vrai exemple, PAUL suivra a son 2e emplacement luxembourgeois).
// Contrairement aux boutons JS de TGTG (verifies en direct : <button>, pas
// de vrai <a href>, donc pas garanti d'etre suivi par Google), chaque ville
// ici est un vrai lien <a href> classique.
function renderBrandPage(brandSlug, members, bagsSaved) {
  const name = brandDisplayName(brandSlug);
  const title = `${name} | relief.lu`;
  const description = `Retrouvez ${name} près de chez vous sur relief.lu : tous leurs emplacements et leurs invendus à prix réduit.`;
  const url = `${SITE}/commercant/marque/${brandSlug}/`;

  const listHtml = members
    .map((m) => `<a href="${m.url}">${escapeHtml(m.city || m.name)} <span>${escapeHtml(m.name)}</span></a>`)
    .join("\n          ");

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="relief.lu">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${url}">
<link rel="icon" href="/icon-192.png">
<style>
  :root{--navy:#16232C;--navy-2:#1E313D;--paper:#EFE6D3;--paper-dim:#B7AB8C;--honey:#E8A33D;}
  *{box-sizing:border-box;}
  body{margin:0;background:var(--navy);color:var(--paper);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}
  .wrap{max-width:720px;margin:0 auto;padding:48px 24px;}
  .logo{display:flex;align-items:center;gap:12px;margin-bottom:40px;}
  .logo img{width:36px;height:36px;border-radius:10px;}
  .logo b{font-size:20px;}
  h1{font-size:32px;line-height:1.2;margin:0 0 12px;}
  h2{font-size:19px;margin:36px 0 4px;}
  p{font-size:17px;line-height:1.6;color:var(--paper-dim);}
  .back{display:inline-block;margin-top:40px;color:var(--paper-dim);text-decoration:none;font-size:15px;}
  .impact-stats{display:flex;gap:24px;flex-wrap:wrap;margin:20px 0;padding:16px 20px;border-radius:12px;background:var(--navy-2);font-size:15px;}
  .impact-stats b{color:var(--paper);}
  .brand-list{display:flex;flex-direction:column;gap:0;margin-top:8px;}
  .brand-list a{display:flex;justify-content:space-between;align-items:center;padding:14px 0;border-top:1px solid var(--navy-2);color:var(--paper);text-decoration:none;font-size:17px;font-weight:600;}
  .brand-list a:last-child{border-bottom:1px solid var(--navy-2);}
  .brand-list a span{color:var(--paper-dim);font-weight:400;font-size:15px;}
</style>
</head>
<body>
  <div class="wrap">
    <div class="logo"><img src="/icon-192.png" alt=""><b>relief.lu</b></div>
    <h1>${escapeHtml(name)}</h1>
    ${tgtgStyleIntro(escapeHtml(name))}
    ${renderImpactStats(bagsSaved)}
    <h2>${escapeHtml(name)} sur relief.lu — explorer par ville</h2>
    <div class="brand-list">
          ${listHtml}
    </div>
    <a class="back" href="${SITE}/app.html" rel="nofollow">← Tous les commerçants relief.lu</a>
  </div>
</body>
</html>`;
}

async function main() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.warn("[generate-merchant-pages] Variables Supabase manquantes, génération ignorée.");
    return;
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  // Interroge merchant_locations (v45) plutôt que merchants directement --
  // adresse/ville/logo/lat/lng ont déménagé là-bas. Reformé en aplatissant
  // le résultat pour que tout le reste de ce script (qui lit merchant.xxx
  // directement) n'ait rien d'autre à changer. address/city/business_name
  // sont "not null" sur merchant_locations, donc plus besoin du filtre
  // .not("address", "is", null) d'avant -- chaque ligne en a toujours une.
  const { data: locations, error } = await supabase
    .from("merchant_locations")
    .select("id, business_name, address, city, logo_url, lat, lng, merchants!inner(verified, waive_service_fee, brand_slug)")
    .eq("merchants.verified", true);

  if (error) {
    console.error("[generate-merchant-pages] Erreur Supabase:", error.message);
    return;
  }

  const merchants = (locations || []).map(({ merchants: entity, ...loc }) => ({
    ...loc,
    waive_service_fee: entity.waive_service_fee,
    brand_slug: entity.brand_slug,
  }));

  // Chiffres reels sitewide (voir renderImpactStats) -- un seul appel,
  // reutilise sur chaque page commercant et chaque page marque. Echec non
  // bloquant (0 par defaut) : un souci d'impact stats ne doit jamais faire
  // echouer la generation des pages SEO elles-memes.
  let bagsSaved = 0;
  try {
    const { data: impactData, error: impactError } = await supabase.rpc("get_impact_stats");
    if (impactError) throw impactError;
    const row = Array.isArray(impactData) ? impactData[0] : impactData;
    bagsSaved = Number(row?.bags_saved || 0);
  } catch (err) {
    console.error("[generate-merchant-pages] Erreur Supabase (impact stats):", err.message || err);
  }

  const merchantIds = (merchants || []).map((m) => m.id);

  // Un seul sachet actif "en vedette" par commerçant (le plus récent) — même
  // logique de disponibilité que loadActiveBags() dans src/lib/bags.js.
  const bagByMerchant = new Map();
  if (merchantIds.length) {
    const { data: bags, error: bagsError } = await supabase
      .from("bags")
      .select("location_id, title, category, price_cents, original_price_cents, quantity_left, pickup_end, status, container_provided, bag_provided, vegetarian, vegan")
      .in("location_id", merchantIds)
      .eq("status", "active")
      .gt("quantity_left", 0)
      .gt("pickup_end", new Date().toISOString())
      .order("created_at", { ascending: false });
    if (bagsError) {
      console.error("[generate-merchant-pages] Erreur Supabase (bags):", bagsError.message);
    } else {
      for (const bag of bags || []) {
        if (!bagByMerchant.has(bag.location_id)) bagByMerchant.set(bag.location_id, bag);
      }
    }
  }

  // Même agrégation que getMerchantRatings() (src/lib/reviews.js), limitée
  // aux commerçants de cette page et sans le détail par critère.
  const ratingByMerchant = new Map();
  if (merchantIds.length) {
    const { data: reviews, error: reviewsError } = await supabase
      .from("reviews")
      .select("location_id, rating")
      .in("location_id", merchantIds);
    if (reviewsError) {
      console.error("[generate-merchant-pages] Erreur Supabase (reviews):", reviewsError.message);
    } else {
      const totals = new Map();
      for (const r of reviews || []) {
        const agg = totals.get(r.location_id) || { sum: 0, count: 0 };
        agg.sum += r.rating;
        agg.count += 1;
        totals.set(r.location_id, agg);
      }
      for (const [id, agg] of totals) ratingByMerchant.set(id, { avg: agg.sum / agg.count, count: agg.count });
    }
  }

  // Repart des URLs déjà présentes dans public/sitemap.xml (copié tel quel
  // dans dist/ par `vite build`, avant que ce script ne tourne) — page
  // d'accueil + pages de contenu SEO (paniers-anti-gaspi-luxembourg.html,
  // gaspillage-alimentaire-luxembourg.html) — plutôt que de ne connaître que
  // "${SITE}/" en dur. Sans ça, ce script écrasait le sitemap avec
  // uniquement l'accueil + les pages commerçant, perdant au passage les
  // pages de contenu qui sont aujourd'hui les seules à être réellement
  // indexées par Google (voir audit SEO du 2026-11-29).
  const usedSlugs = new Set();
  let urls;
  try {
    const existingSitemap = readFileSync(resolve(DIST, "sitemap.xml"), "utf8");
    urls = [...existingSitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  } catch {
    urls = [];
  }
  if (!urls.includes(`${SITE}/`)) urls.unshift(`${SITE}/`);

  // Slugs calcules a l'avance pour tout le monde (pas seulement au fil de
  // l'ecriture des pages individuelles) : les pages marque, generees apres,
  // ont besoin de connaitre l'URL finale de chacun de leurs emplacements.
  const slugByMerchant = new Map();
  for (const merchant of merchants || []) {
    let slug = slugify(`${merchant.business_name}-${merchant.city || ""}`);
    if (usedSlugs.has(slug)) slug = `${slug}-${merchant.id.slice(0, 6)}`;
    usedSlugs.add(slug);
    slugByMerchant.set(merchant.id, slug);
  }

  // Regroupe par enseigne (brand_slug, schema-v43) -- seules les marques a 2
  // emplacements ou plus relief.lu ont droit a une page "marque" (sinon
  // redondante avec la page de l'unique emplacement, et a risque de contenu
  // trop fin -- voir audit SEO 2026-11-29).
  const merchantsByBrand = new Map();
  for (const merchant of merchants || []) {
    if (!merchant.brand_slug) continue;
    if (!merchantsByBrand.has(merchant.brand_slug)) merchantsByBrand.set(merchant.brand_slug, []);
    merchantsByBrand.get(merchant.brand_slug).push(merchant);
  }
  const qualifyingBrands = new Set([...merchantsByBrand.entries()].filter(([, list]) => list.length >= 2).map(([slug]) => slug));

  for (const merchant of merchants || []) {
    const slug = slugByMerchant.get(merchant.id);
    const dir = resolve(DIST, "commercant", slug);
    mkdirSync(dir, { recursive: true });
    const bag = bagByMerchant.get(merchant.id) || null;
    const rating = ratingByMerchant.get(merchant.id) || null;
    const brandLink =
      merchant.brand_slug && qualifyingBrands.has(merchant.brand_slug)
        ? { url: `${SITE}/commercant/marque/${merchant.brand_slug}/`, name: brandDisplayName(merchant.brand_slug) }
        : null;
    // SVG inline (pas de fichier image à part) : scanner ce QR depuis le
    // même lien "Voir les paniers disponibles" fait basculer un visiteur
    // desktop directement vers l'app sur son mobile, sans taper d'URL.
    const qrSvg = await QRCode.toString(`${SITE}/app.html?merchant=${merchant.id}`, {
      type: "svg",
      margin: 0,
      color: { dark: "#16232C", light: "#FFFFFF" },
    });
    writeFileSync(resolve(dir, "index.html"), renderPage(merchant, slug, bag, rating, qrSvg, bagsSaved, brandLink));
    urls.push(`${SITE}/commercant/${slug}/`);
  }

  for (const brandSlug of qualifyingBrands) {
    const members = merchantsByBrand.get(brandSlug).map((m) => ({
      name: m.business_name,
      city: m.city,
      url: `${SITE}/commercant/${slugByMerchant.get(m.id)}/`,
    }));
    const dir = resolve(DIST, "commercant", "marque", brandSlug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, "index.html"), renderBrandPage(brandSlug, members, bagsSaved));
    urls.push(`${SITE}/commercant/marque/${brandSlug}/`);
  }

  const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${u}</loc></url>`).join("\n")}
</urlset>
`;
  writeFileSync(resolve(DIST, "sitemap.xml"), sitemap);

  console.log(`[generate-merchant-pages] ${merchants?.length || 0} page(s) commerçant générée(s), ${qualifyingBrands.size} page(s) marque générée(s), sitemap mis à jour (${urls.length} URL(s)).`);
}

main().catch((err) => {
  // Ne doit jamais faire échouer le build/déploiement pour un souci SEO annexe.
  console.error("[generate-merchant-pages] Erreur inattendue:", err);
});
