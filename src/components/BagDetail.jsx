import { useEffect, useState } from "react";
import { MapContainer, TileLayer, Marker } from "react-leaflet";
import QRCode from "qrcode";
import { useI18n } from "../lib/i18n.jsx";
import { formatPickupWindow, isToday, isTomorrow } from "./BagCard.jsx";
import { merchantMarkerIcon } from "../lib/leafletIcon";
import { notifyEngaged } from "./InstallPrompt.jsx";
import { displayPriceCents } from "../lib/pricing.js";
import { trackEvent } from "../lib/analytics";
import { hasCashNoShowHistory } from "../lib/reservations";
import { arePaymentsLive } from "../lib/payments";
import { useBackClose } from "../lib/useBackClose";

// Icône "Share2" de Lucide (trois points reliés) — même icône que celle
// utilisée pour "Partager" dans tatuca, pour rester cohérent entre les apps.
function ShareIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
      <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
    </svg>
  );
}

// Page détail d'un sachet, façon TGTG (grande photo, infos du commerçant,
// description, carte + itinéraire) — remplace le clic direct sur "Réserver"
// qui n'ouvrait jusqu'ici que la petite modale, sans vue d'ensemble du sachet.
// "Emballages" et "Ingrédients & Allergènes" reprennent le texte générique
// fixe de la référence — le contenu d'un panier surprise varie chaque jour,
// donc TGTG ne demande pas au commerçant de le détailler à chaque sachet.
export default function BagDetail({ bag, user, rating, isFavorite, onToggleFavorite, onBack, onReserve, onOpenMerchant, distanceKm }) {
  const { lang, t } = useI18n();
  const merchant = bag.merchants;
  const hasDiscount = bag.original_price_cents && bag.original_price_cents > bag.price_cents;
  const soldOut = bag.status === "sold_out";
  const [scrolled, setScrolled] = useState(false);
  const [allergensOpen, setAllergensOpen] = useState(false);
  // Quantité/prix/bouton réserver vivent directement sur la fiche (façon
  // TGTG — voir capture du 28/11, le sélecteur et "Réserver" sont sur CET
  // écran, pas dans une modale séparée) : ReserveModal ne sert plus qu'au
  // disclaimer puis au paiement, voir onReserve plus bas et ses
  // initialQty/initialPaymentChoice côté PublicView/FavoritesView.
  const [qty, setQty] = useState(1);
  useEffect(() => setQty(1), [bag.id]);
  const maxQty = Math.max(1, bag.quantity_left ?? 1);
  // Démarre bloqué (fail-closed, même raisonnement que ReserveModal.jsx) —
  // RÉGRESSION CORRIGÉE : cette page affichait les boutons de paiement sans
  // jamais vérifier ce flag (il n'était contrôlé que dans ReserveModal, qui
  // ne gardait plus ce rôle une fois quantité/prix/réserver déplacés ici
  // lors de la fusion BagDetail/ReserveModal). ReserveModal re-vérifie quand
  // même paymentsLive avant toute réservation réelle (double sécurité), mais
  // il ne faut pas compter sur une deuxième couche pour masquer un bouton.
  const [paymentsLive, setPaymentsLive] = useState(false);
  useEffect(() => {
    arePaymentsLive().then(setPaymentsLive);
  }, []);
  function changeQty(delta) {
    setQty((q) => Math.min(maxQty, Math.max(1, q + delta)));
  }
  // Un seul no-show en espèces désactive l'option pour ce compte
  // (schema-v39) — même vérification que ReserveModal.jsx, dupliquée ici
  // puisque le choix du mode de paiement se fait maintenant à cet endroit.
  const [cashEligible, setCashEligible] = useState(true);
  useEffect(() => {
    if (user && bag.merchants?.cash_enabled) {
      hasCashNoShowHistory(user.id).then((hasNoShow) => setCashEligible(!hasNoShow));
    } else {
      setCashEligible(true);
    }
  }, [bag.id, user, bag.merchants?.cash_enabled]);
  // Même pattern que .overlay.closing (voir LegalModal.jsx / index.css) :
  // sans ce délai, onBack() démonte la page instantanément et l'animation
  // de sortie (sheet-down) n'a jamais le temps de jouer.
  const [closing, setClosing] = useState(false);
  // L'animation doit jouer qu'on ferme via le bouton visible OU via le
  // geste/bouton "retour" natif du téléphone (PWA) — donc c'est CETTE
  // fonction, pas un onBack direct, qui est branchée sur useBackClose.
  // Voir useBackClose.js : requestBack ci-dessous passe par
  // history.back(), qui déclenche le même popstate que le geste natif,
  // donc les deux déclencheurs retombent sur exactement ce même chemin.
  function animatedClose() {
    if (closing) return;
    setClosing(true);
    setTimeout(onBack, 220);
  }
  const requestBack = useBackClose(animatedClose);
  // QR code affiché uniquement sur grand écran (voir .bag-detail-side dans
  // index.css) — façon TGTG, pour qu'un visiteur sur ordinateur puisse
  // continuer sur son téléphone plutôt que de réserver depuis le web. Même
  // URL et mêmes couleurs que le QR de la page statique commerçant
  // (scripts/generate-merchant-pages.mjs), généré ici côté client puisque
  // cette vue est la vraie page vivante de l'app, pas un fichier statique.
  const [qrSvg, setQrSvg] = useState(null);
  useEffect(() => {
    if (!bag.merchant_id) return;
    QRCode.toString(`${window.location.origin}/app.html?merchant=${bag.merchant_id}`, {
      type: "svg",
      margin: 0,
      color: { dark: "#16232C", light: "#FFFFFF" },
    })
      .then(setQrSvg)
      .catch(() => {});
  }, [bag.merchant_id]);

  useEffect(() => {
    const el = document.querySelector(".bag-detail");
    function onScroll() {
      setScrolled(el.scrollTop > 180);
    }
    el?.addEventListener("scroll", onScroll);
    return () => el?.removeEventListener("scroll", onScroll);
  }, []);

  // Signal d'engagement pour le bandeau d'installation PWA — ouvrir le détail
  // d'un sachet montre un vrai intérêt, pas besoin d'attendre un paiement.
  useEffect(() => {
    notifyEngaged();
  }, [bag.id]);

  // Premier maillon du funnel mesurable (Parcourir -> ouvrir un panier ->
  // réserver -> payer) — jusqu'ici seuls CompleteRegistration et Purchase
  // étaient suivis, impossible de voir où les gens décrochent entre les deux.
  useEffect(() => {
    trackEvent("ViewContent", {
      content_ids: [bag.id],
      content_type: "product",
      value: displayPriceCents(bag.price_cents, bag.merchants?.waive_service_fee) / 100,
      currency: "EUR",
    });
  }, [bag.id]);

  const address = [merchant?.address, merchant?.city].filter(Boolean).join(", ");
  const hasCoords = merchant?.lat != null && merchant?.lng != null;
  const directionsUrl = hasCoords ? `https://www.google.com/maps/dir/?api=1&destination=${merchant.lat},${merchant.lng}` : null;

  function handleShare() {
    if (navigator.share) {
      navigator.share({ title: bag.title, text: `${bag.title} — ${merchant?.business_name || ""}`, url: window.location.href }).catch(() => {});
    }
  }

  return (
    <div className={`bag-detail${closing ? " closing" : ""}`}>
      {/* En-tête compacte qui remplace la grande photo une fois qu'on a
          scrollé — même bascule que sur la référence, pour garder le nom du
          commerçant et les actions (retour/partage/favori) visibles. */}
      <div className={`bag-detail-compact-header ${scrolled ? "visible" : ""}`}>
        <button className="icon-circle" onClick={requestBack} aria-label="back">
          ←
        </button>
        <b>{merchant?.business_name}</b>
        <div style={{ display: "flex", gap: 10 }}>
          {navigator.share && (
            <button className="icon-circle" onClick={handleShare} aria-label="share">
              <ShareIcon />
            </button>
          )}
          {onToggleFavorite && (
            <button className={`icon-circle ${isFavorite ? "active" : ""}`} onClick={() => onToggleFavorite(bag.location_id)} aria-label="favorite">
              {isFavorite ? "♥" : "♡"}
            </button>
          )}
        </div>
      </div>
      <div
        className="bag-detail-hero"
        style={
          bag.image_url
            ? { backgroundImage: `url('${bag.image_url}')` }
            : bag.merchants?.banner_url
            ? { backgroundImage: `url('${bag.merchants.banner_url}')` }
            : undefined
        }
      >
        {!bag.image_url && !bag.merchants?.banner_url && <span className="bag-detail-hero-fallback">🥡</span>}
        <div className="bag-detail-hero-top">
          <button className="icon-circle" onClick={requestBack} aria-label="back">
            ←
          </button>
          <div style={{ display: "flex", gap: 10 }}>
            {navigator.share && (
              <button className="icon-circle" onClick={handleShare} aria-label="share">
                ↗
              </button>
            )}
            {onToggleFavorite && (
              <button className={`icon-circle ${isFavorite ? "active" : ""}`} onClick={() => onToggleFavorite(bag.location_id)} aria-label="favorite">
                {isFavorite ? "♥" : "♡"}
              </button>
            )}
          </div>
        </div>
        <div className="bag-detail-hero-bottom">
          <div className="bag-detail-hero-badges">
            <span className="pill-base badge-availability" style={{ position: "static" }}>
              {bag.quantity_left} {t("badge.available")}
            </span>
            <span className="pill-base chip-pill">{t(`merchant.category.${bag.category}`)}</span>
          </div>
          {merchant && (
            <div className="bag-detail-merchant">
              {merchant.logo_url && (
                <div className="merchant-logo" style={{ position: "static", width: 40, height: 40 }}>
                  <img src={merchant.logo_url} alt="" loading="lazy" />
                </div>
              )}
              <b>{merchant.business_name}</b>
            </div>
          )}
        </div>
      </div>

      <div className="bag-detail-body">
        <h1>{bag.title}</h1>
        {rating && (
          <div className="bag-detail-rating">
            <span className="stars">★</span> {rating.avg.toFixed(1)} <span className="page-sub" style={{ margin: 0 }}>({rating.count})</span>
          </div>
        )}
        <div className="bag-detail-row">
          <span>
            🕒 {t("pickupWindow")} {formatPickupWindow(bag.pickup_start, bag.pickup_end, lang)}
            {distanceKm != null && <> · {distanceKm.toFixed(1)} km</>}
          </span>
          {isToday(bag.pickup_start) && <span className="pill-base chip-pill-outline">{t("bagDetail.today")}</span>}
          {isTomorrow(bag.pickup_start) && <span className="pill-base chip-pill-outline">{t("bagDetail.tomorrow")}</span>}
          {bag.vegan && <span className="pill-base chip-pill-outline">🌿 {t("diet.vegan")}</span>}
          {!bag.vegan && bag.vegetarian && <span className="pill-base chip-pill-outline">🌱 {t("diet.vegetarian")}</span>}
        </div>

        {address && onOpenMerchant && (
          <>
            <div className="divider" />
            <button className="bag-detail-address" onClick={() => onOpenMerchant({ ...merchant, id: bag.merchant_id })}>
              <span>
                <span className="bag-detail-address-line">📍 {address}</span>
                <span className="bag-detail-address-sub">{t("bagDetail.seeMerchant")}</span>
              </span>
              <span className="chevron">›</span>
            </button>
          </>
        )}

        <div className="bag-detail-availability-banner">
          {soldOut ? t("badge.soldOut") : `${bag.quantity_left} ${t("badge.available")}`}
        </div>

        {/* Sachet épuisé : on remplace l'incitation aux notifications par une
            invitation à mettre le commerçant en favori (façon TGTG), plus la
            prochaine heure de disponibilité si le sachet est récurrent —
            réserver n'étant plus possible, l'incitation change d'objectif. */}
        {soldOut && onToggleFavorite && !isFavorite && (
          <button className="notify-toggle-row" onClick={() => onToggleFavorite(bag.location_id)}>
            <span>{t("bagDetail.favoritePrompt")}</span>
            <span>♡</span>
          </button>
        )}
        {soldOut && bag.is_recurring && (
          <div className="revisit-row">
            📅 {t("bagDetail.comeBackAt")}{" "}
            <b>{new Date(bag.pickup_start).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })}</b> {t("bagDetail.tomorrowLower")}
          </div>
        )}

        {!soldOut && onToggleFavorite && (
          <button className="notify-toggle-row" onClick={() => onToggleFavorite(bag.location_id)}>
            <span>🔔 {t("bagDetail.notify")}</span>
            <span className={`toggle-switch ${isFavorite ? "on" : ""}`}>
              <span className="toggle-knob" />
            </span>
          </button>
        )}

        <div className="divider" />
        <h2>{t("bagDetail.about")}</h2>
        <p className="page-sub" style={{ marginBottom: 10 }}>🌱 {t("bagDetail.about.intro")}</p>
        <p className="page-sub" style={{ marginBottom: 10 }}>{t(`bagDetail.about.${bag.category || "autre"}`)}</p>
        <p className="page-sub" style={{ marginBottom: 10 }}>👉 {t("bagDetail.about.surprise")}</p>
        <p className="page-sub" style={{ marginBottom: 12 }}>💡 {t("bagDetail.about.fact")}</p>
        <span className="pill-base chip-pill-outline">{t(`merchant.category.${bag.category || "autre"}`)}</span>

        {rating?.criteria && Object.keys(rating.criteria).length > 0 && (
          <>
            <div className="divider" />
            <div className="row" style={{ alignItems: "flex-start" }}>
              <div>
                <h2>{t("bagDetail.overallExperience")}</h2>
                <p className="page-sub" style={{ marginTop: -4 }}>
                  {t("bagDetail.basedOnReviewsPrefix")} {rating.count} {t(rating.count === 1 ? "bagDetail.basedOnReviewsSuffixSingular" : "bagDetail.basedOnReviewsSuffix")}
                </p>
              </div>
              <div className="overall-rating-box">
                <span className="stars">★</span> {rating.avg.toFixed(1)}
              </div>
            </div>
            {["collecte", "qualite", "variete", "quantite"].map(
              (key) =>
                rating.criteria[key] != null && (
                  <div className="rating-bar-row" key={key}>
                    <span>
                      {t(`review.criteria.${key}`)} <b>{rating.criteria[key].toFixed(1)}</b>
                    </span>
                    <div className="rating-bar-track">
                      <div className="rating-bar-fill" style={{ width: `${(rating.criteria[key] / 5) * 100}%` }} />
                    </div>
                  </div>
                )
            )}
          </>
        )}

        {hasCoords && (
          <>
            <div className="divider" />
            <h2>{t("bagDetail.itinerary.title")}</h2>
            <div className="map-container" style={{ height: 200 }}>
              <MapContainer center={[merchant.lat, merchant.lng]} zoom={14} scrollWheelZoom={false} dragging={false} style={{ width: "100%", height: "100%" }}>
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />
                <Marker position={[merchant.lat, merchant.lng]} icon={merchantMarkerIcon(merchant.logo_url)} />
              </MapContainer>
            </div>
            <a className="btn secondary" style={{ display: "block", textAlign: "center", marginTop: 12 }} href={directionsUrl} target="_blank" rel="noreferrer">
              {t("bagDetail.directions")}
            </a>
          </>
        )}

        <div className="divider" />
        <h2>{t("bagDetail.collect.title")}</h2>
        <p className="page-sub" style={{ marginBottom: 0 }}>{t("bagDetail.collect.text")}</p>

        <div className="divider" />
        <h2>{t("bagDetail.packaging.title")}</h2>
        <div className="packaging-cards">
          <div className="packaging-card">
            <span className="packaging-icon">📦</span>
            <b>{t("bagDetail.packaging.container")}</b>
            <span className="page-sub" style={{ margin: 0 }}>
              {bag.container_provided ? t("bagDetail.packaging.provided") : t("bagDetail.packaging.notProvided")}
            </span>
          </div>
          <div className="packaging-card">
            <span className="packaging-icon">🛍️</span>
            <b>{t("bagDetail.packaging.bag")}</b>
            <span className="page-sub" style={{ margin: 0 }}>
              {bag.bag_provided ? t("bagDetail.packaging.provided") : t("bagDetail.packaging.notProvided")}
            </span>
          </div>
        </div>
        {!bag.container_provided && !bag.bag_provided && (
          <div className="info-banner">ℹ️ {t("bagDetail.packaging.info")}</div>
        )}
        {!bag.container_provided && bag.bag_provided && (
          <div className="info-banner">ℹ️ {t("bagDetail.packaging.infoContainer")}</div>
        )}
        {bag.container_provided && !bag.bag_provided && (
          <div className="info-banner">ℹ️ {t("bagDetail.packaging.infoBag")}</div>
        )}

        <div className="divider" />
        <button className="accordion-toggle" onClick={() => setAllergensOpen((v) => !v)}>
          <h2 style={{ margin: 0 }}>{t("bagDetail.allergens.title")}</h2>
          <span className={`chevron-down ${allergensOpen ? "open" : ""}`}>⌄</span>
        </button>
        {allergensOpen && <p className="page-sub" style={{ marginTop: 10 }}>{t("bagDetail.allergens.text")}</p>}
      </div>

      {/* .bag-detail-side n'existe que pour le repositionnement CSS sur
          grand écran (voir index.css) — sur mobile c'est un simple
          conteneur neutre, le QR reste masqué et .bag-detail-sticky garde
          son comportement fixe en bas d'écran habituel. */}
      <div className="bag-detail-side">
        {qrSvg && (
          <>
            <div className="bag-detail-qr-card" dangerouslySetInnerHTML={{ __html: qrSvg }} />
            <p className="bag-detail-qr-label">{t("bagDetail.continueOnMobile")}</p>
          </>
        )}
        <div className="bag-detail-sticky">
          {!soldOut && (
            <div className="qty-stepper">
              <button type="button" onClick={() => changeQty(-1)} disabled={qty <= 1} aria-label="-">
                −
              </button>
              <span className="figures">{qty}</span>
              <button type="button" onClick={() => changeQty(1)} disabled={qty >= maxQty} aria-label="+">
                +
              </button>
            </div>
          )}
          <span>
            {hasDiscount && <span className="price-original">{(bag.original_price_cents / 100).toFixed(2)} €</span>}
            <span className="price">
              {((displayPriceCents(bag.price_cents, bag.merchants?.waive_service_fee) * qty) / 100).toFixed(2)} €
            </span>
          </span>
          <div className="bag-detail-pay-actions">
            {soldOut ? (
              <button className="btn" disabled>
                {t("badge.soldOut")}
              </button>
            ) : !paymentsLive ? (
              <p className="page-sub" style={{ margin: 0 }}>
                {t("reserve.paymentsComingSoon")}
              </p>
            ) : bag.merchants?.cash_enabled ? (
              <>
                <button className="btn" onClick={() => onReserve(bag, { qty, paymentChoice: "card" })}>
                  {t("reserve.payCard")}
                </button>
                {cashEligible && (
                  <button className="btn secondary" onClick={() => onReserve(bag, { qty, paymentChoice: "cash" })}>
                    {t("reserve.payCash")}
                  </button>
                )}
              </>
            ) : (
              <button className="btn" onClick={() => onReserve(bag, { qty, paymentChoice: "card" })}>
                {t("reserve")}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
