import { useI18n } from "../lib/i18n.jsx";
import { isToday } from "./BagCard.jsx";

// Un commerçant vérifié sans panier actif en ce moment (tout nouveau, ou
// simplement entre deux fournées) — mélangé directement dans la même grille
// que les vrais paniers (voir PublicView.jsx), avec le même gabarit de carte
// que BagCard, plutôt que relégué dans un carousel à part : donne
// l'impression d'un réseau vivant et dense plutôt que de cacher ces
// commerçants ailleurs. Grisé via .card-placeholder (index.css) — jamais
// confondu avec un vrai panier réservable. Cliquable (onOpen) vers la fiche
// commerçant complète (MerchantProfile.jsx), qui réutilise le même aperçu
// grisé en plus grand.
//
// Façon TGTG (capture fournie le 2026-11-29) : plutôt qu'une carte
// générique (juste logo + nom), on montre le DERNIER panier publié par ce
// commerçant (même expiré/épuisé, voir merchant.lastBag dans bags.js) —
// photo et prix réels, grisés par le même filtre CSS que le reste de la
// carte, pour donner un vrai aperçu de ce qu'il propose d'habitude plutôt
// que de laisser deviner. Un commerçant qui n'a encore jamais rien publié
// (lastBag === null) retombe sur l'ancien texte générique.
export default function MerchantPlaceholderCard({ merchant, distanceKm, onOpen, onToggleFavorite, isFavorite }) {
  const { t } = useI18n();
  const bag = merchant.lastBag;
  const hasDiscount = bag?.original_price_cents && bag.original_price_cents > bag.price_cents;
  // "Épuisé aujourd'hui" seulement si le dernier panier était bien prévu
  // aujourd'hui — sinon ce serait faux pour un commerçant épuisé depuis
  // des semaines (lastBag peut être n'importe quel panier passé, voir
  // loadMerchantsWithoutActiveBag dans lib/bags.js).
  const soldOutToday = bag && isToday(bag.pickup_start);

  return (
    <div
      className="card card-placeholder"
      onClick={() => onOpen?.(merchant)}
      style={onOpen ? { cursor: "pointer" } : undefined}
    >
      {/* La bannière du commerçant ne sert de photo de repli QUE s'il y a
          vraiment un panier à montrer à côté (bag truthy) — sinon on se
          retrouvait avec une vraie photo mais sans prix ni bouton, un
          entre-deux visuellement incohérent (signalé le 2026-11-29) entre
          la carte complète et le générique simple. Sans panier, jamais de
          photo du tout, même si une bannière existe. */}
      <div
        className="thumb"
        style={
          bag?.image_url
            ? { backgroundImage: `url('${bag.image_url}')` }
            : bag && merchant.banner_url
            ? { backgroundImage: `url('${merchant.banner_url}')` }
            : undefined
        }
      >
        {!bag?.image_url && !(bag && merchant.banner_url) && "🥡"}
        <div className="pill-base badge-availability badge-sold-out">
          {soldOutToday ? t("public.soldOutTodayBadge") : t("public.comingSoon")}
        </div>
        {merchant.logo_url && (
          <div className="merchant-logo">
            <img src={merchant.logo_url} alt="" loading="lazy" />
          </div>
        )}
      </div>
      <div className="body">
        <div className="merchant row">
          <span>{merchant.business_name}</span>
          {onToggleFavorite && (
            <button
              className={`favorite-btn-inline ${isFavorite ? "active" : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(merchant.id);
              }}
            >
              {isFavorite ? "♥" : "♡"}
            </button>
          )}
        </div>
        <h3>{bag?.title || t("public.noBagRightNow")}</h3>
        <div className="meta">
          {merchant.city}
          {distanceKm != null && <> · {distanceKm.toFixed(1)} km</>}
        </div>
        {bag && (
          <div className="row" style={{ marginTop: 10 }}>
            <span>
              {hasDiscount && <span className="price-original">{(bag.original_price_cents / 100).toFixed(2)} €</span>}
              <span className="price">{(bag.price_cents / 100).toFixed(2)} €</span>
            </span>
            <button className="btn small" disabled>
              {t("public.checkLater")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
