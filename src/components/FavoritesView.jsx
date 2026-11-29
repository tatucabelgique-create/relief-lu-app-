import { useEffect, useState, lazy, Suspense } from "react";
import { useI18n } from "../lib/i18n.jsx";
import { loadActiveBags } from "../lib/bags";
import { useFavorites } from "../lib/favorites";
import BagCard from "./BagCard.jsx";
// Chargé à la demande — voir le même commentaire dans PublicView.jsx.
const BagDetail = lazy(() => import("./BagDetail.jsx"));
import MerchantProfile from "./MerchantProfile.jsx";
import ReserveModal from "./ReserveModal.jsx";
import AuthPrompt from "./AuthPrompt.jsx";
import NotificationToggle from "./NotificationToggle.jsx";
import CityNotifications from "./CityNotifications.jsx";
import DailyReminders from "./DailyReminders.jsx";

export default function FavoritesView({ user }) {
  const { t } = useI18n();
  const [bags, setBags] = useState(null);
  const [reserving, setReserving] = useState(null);
  const [reserveOptions, setReserveOptions] = useState(null);
  const [viewingDetail, setViewingDetail] = useState(null);
  const [viewingMerchant, setViewingMerchant] = useState(null);
  const { favoriteIds, toggleFavorite } = useFavorites(user);

  async function refresh() {
    setBags(await loadActiveBags());
  }

  useEffect(() => {
    refresh();
    function onVisible() {
      if (document.visibilityState === "visible") refresh();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const favBags = (bags || []).filter((b) => favoriteIds.has(b.merchant_id));

  return (
    <div>
      <h1 className="page-title">{t("nav.favorites")}</h1>
      {!user ? (
        <div className="panel">
          <AuthPrompt view="favorites" />
        </div>
      ) : bags === null ? (
        <p className="page-sub">{t("public.loading")}</p>
      ) : (
        <>
        <NotificationToggle user={user} />
        <CityNotifications user={user} />
        <DailyReminders user={user} />
        <div className="grid">
          {!favBags.length ? (
            <div className="empty">{t("favorites.empty")}</div>
          ) : (
            favBags.map((bag) => (
              <BagCard
                key={bag.id}
                bag={bag}
                onReserve={(bag) => {
                  setReserving(bag);
                  setReserveOptions(null);
                }}
                onOpenDetail={setViewingDetail}
                onToggleFavorite={toggleFavorite}
                isFavorite={favoriteIds.has(bag.merchant_id)}
              />
            ))
          )}
        </div>
        </>
      )}
      {viewingDetail && (
        <Suspense fallback={null}>
          <BagDetail
            bag={viewingDetail}
            user={user}
            isFavorite={favoriteIds.has(viewingDetail.merchant_id)}
            onToggleFavorite={toggleFavorite}
            onBack={() => setViewingDetail(null)}
            onOpenMerchant={setViewingMerchant}
            onReserve={(bag, options) => {
              setViewingDetail(null);
              setReserving(bag);
              setReserveOptions(options || null);
            }}
          />
        </Suspense>
      )}
      {viewingMerchant && (
        <MerchantProfile
          merchant={viewingMerchant}
          bags={(bags || []).filter((b) => b.merchant_id === viewingMerchant.id)}
          onBack={() => setViewingMerchant(null)}
          onOpenBag={(bag) => {
            setViewingMerchant(null);
            setViewingDetail(bag);
          }}
        />
      )}
      <ReserveModal
        bag={reserving}
        user={user}
        initialQty={reserveOptions?.qty}
        initialPaymentChoice={reserveOptions?.paymentChoice}
        onClose={() => setReserving(null)}
        onReserved={refresh}
      />
    </div>
  );
}
