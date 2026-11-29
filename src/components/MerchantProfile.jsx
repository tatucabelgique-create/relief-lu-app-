import { MapContainer, TileLayer, Marker } from "react-leaflet";
import { useI18n } from "../lib/i18n.jsx";
import { formatPickupWindow } from "./BagCard.jsx";
import { merchantMarkerIcon } from "../lib/leafletIcon";
import { useBackClose } from "../lib/useBackClose";

// Page profil commerçant façon TGTG, atteinte en tapant l'adresse depuis la
// fiche sachet — regroupe adresse/carte (retirées de BagDetail pour éviter
// le doublon) et la liste des autres paniers actifs de ce commerçant.
export default function MerchantProfile({ merchant, bags, rating, distanceKm, onBack, onOpenBag }) {
  const { lang, t } = useI18n();
  // Avant un hook conditionnel plus bas (if !merchant return null) —
  // toujours appelé, voir useBackClose.js pour pourquoi (retour natif PWA).
  const requestBack = useBackClose(onBack);
  if (!merchant) return null;

  const address = [merchant.address, [merchant.postal_code, merchant.city].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const hasCoords = merchant.lat != null && merchant.lng != null;
  const directionsUrl = hasCoords ? `https://www.google.com/maps/dir/?api=1&destination=${merchant.lat},${merchant.lng}` : null;

  return (
    <div className="bag-detail">
      <div className="bag-detail-compact-header visible">
        <button className="icon-circle" onClick={requestBack} aria-label="back">
          ←
        </button>
        <b>{merchant.business_name}</b>
        <span style={{ width: 38 }} />
      </div>

      <div className="bag-detail-body" style={{ paddingTop: 74 }}>
        <div className="merchant-profile-head">
          {merchant.logo_url && (
            <div className="merchant-logo" style={{ position: "static", width: 56, height: 56 }}>
              <img src={merchant.logo_url} alt="" loading="lazy" />
            </div>
          )}
          <div>
            <h1 style={{ margin: 0, fontSize: 20 }}>{merchant.business_name}</h1>
            {distanceKm != null && (
              <p className="page-sub" style={{ margin: 0 }}>
                {distanceKm.toFixed(1)} km
              </p>
            )}
          </div>
        </div>

        {rating && (
          <div className="bag-detail-rating">
            <span className="stars">★</span> {rating.avg.toFixed(1)}{" "}
            <span className="page-sub" style={{ margin: 0 }}>
              ({rating.count} {t("merchantProfile.reviews")})
            </span>
          </div>
        )}

        {address && (
          <>
            <div className="divider" />
            <a className="bag-detail-address" href={directionsUrl || "#"} target={directionsUrl ? "_blank" : undefined} rel="noreferrer">
              <span className="bag-detail-address-line">📍 {address}</span>
              <span className="chevron">›</span>
            </a>
          </>
        )}

        <div className="divider" />
        <h2>{t("merchantProfile.activeBags")}</h2>
        {!bags.length ? (
          merchant.lastBag ? (
            // Façon TGTG (capture fournie le 2026-11-29) : montre le dernier
            // panier publié par ce commerçant, grisé, plutôt qu'un simple
            // texte "aucun panier" — donne un vrai aperçu de ce qu'il
            // propose d'habitude. Voir merchant.lastBag dans bags.js
            // (loadMerchantsWithoutActiveBag) et MerchantPlaceholderCard.jsx
            // pour le même traitement sur la carte liste.
            <div className="card card-placeholder" style={{ cursor: "default" }}>
              <div
                className="thumb"
                style={
                  merchant.lastBag.image_url
                    ? { backgroundImage: `url('${merchant.lastBag.image_url}')` }
                    : merchant.banner_url
                    ? { backgroundImage: `url('${merchant.banner_url}')` }
                    : undefined
                }
              >
                {!merchant.lastBag.image_url && !merchant.banner_url && "🥡"}
                <div className="pill-base badge-availability badge-sold-out">{t("public.comingSoon")}</div>
              </div>
              <div className="body">
                <h3>{merchant.lastBag.title}</h3>
                <div className="row" style={{ marginTop: 10 }}>
                  <span>
                    {merchant.lastBag.original_price_cents && merchant.lastBag.original_price_cents > merchant.lastBag.price_cents && (
                      <span className="price-original">{(merchant.lastBag.original_price_cents / 100).toFixed(2)} €</span>
                    )}
                    <span className="price">{(merchant.lastBag.price_cents / 100).toFixed(2)} €</span>
                  </span>
                  <button className="btn small" disabled>
                    {t("public.checkLater")}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <p className="page-sub">{t("merchantProfile.noBags")}</p>
          )
        ) : (
          <div className="merchant-bag-list">
            {bags.map((bag) => (
              <button key={bag.id} className="merchant-bag-row" onClick={() => onOpenBag(bag)}>
                <div
                  className="merchant-bag-row-thumb"
                  style={
                    bag.image_url
                      ? { backgroundImage: `url('${bag.image_url}')` }
                      : merchant.banner_url
                      ? { backgroundImage: `url('${merchant.banner_url}')` }
                      : undefined
                  }
                >
                  {!bag.image_url && !merchant.banner_url && "🥡"}
                </div>
                <div style={{ flex: 1 }}>
                  <b>{bag.title}</b>
                  <span className="page-sub">{formatPickupWindow(bag.pickup_start, bag.pickup_end, lang)}</span>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span className="price">{(bag.price_cents / 100).toFixed(2)} €</span>
                  <span className="chevron">›</span>
                </div>
              </button>
            ))}
          </div>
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
      </div>
    </div>
  );
}
