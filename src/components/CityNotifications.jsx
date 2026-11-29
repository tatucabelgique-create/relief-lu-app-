import { useEffect, useState } from "react";
import { useI18n } from "../lib/i18n.jsx";
import CityAutocomplete from "./CityAutocomplete.jsx";
import { getCitySubscriptions, subscribeToCity, unsubscribeFromCity } from "../lib/cityNotifications";
import { isPushSupported } from "../lib/push";

// Complète les favoris (liés à un commerçant précis déjà connu) : ici, on
// s'abonne à une ville entière pour être alerté dès qu'un panier y est
// publié, même par un commerçant qu'on ne suit pas encore.
//
// N'affiche plus qu'une recherche + les pastilles des villes DÉJÀ suivies —
// avant le passage à la liste complète des 532 localités (voir
// src/lib/cities.js), ce composant affichait une pastille par ville
// disponible d'un coup : un mur de 532 boutons, plus du tout utilisable.
export default function CityNotifications({ user }) {
  const { t } = useI18n();
  const [cities, setCities] = useState(null);
  const [pending, setPending] = useState(null);
  const [addValue, setAddValue] = useState("");

  useEffect(() => {
    if (!user) return;
    getCitySubscriptions(user.id)
      .then(setCities)
      .catch(() => setCities(new Set()));
  }, [user]);

  if (!user || !isPushSupported() || cities === null) return null;

  async function toggle(city) {
    setPending(city);
    const next = new Set(cities);
    try {
      if (next.has(city)) {
        await unsubscribeFromCity(user.id, city);
        next.delete(city);
      } else {
        await subscribeToCity(user.id, city);
        next.add(city);
      }
      setCities(next);
    } catch {
      // best-effort — l'état affiché reste inchangé si l'appel échoue.
    }
    setPending(null);
  }

  return (
    <div style={{ marginBottom: 20 }}>
      <p className="page-sub" style={{ marginBottom: 10 }}>{t("cityNotif.hint")}</p>
      <CityAutocomplete
        value={addValue}
        onChange={(city) => {
          setAddValue("");
          // Une ville déjà suivie qu'on re-sélectionne ne doit pas repartir
          // un appel d'abonnement en double.
          if (city && !cities.has(city)) toggle(city);
        }}
        placeholder={t("cityNotif.addPlaceholder")}
      />
      {cities.size > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
          {[...cities].sort().map((city) => (
            <button
              key={city}
              className="pill-base chip-pill-outline active"
              style={{
                cursor: "pointer",
                border: "1px solid rgba(239,230,211,0.3)",
                background: "var(--honey)",
                color: "var(--navy)",
                opacity: pending === city ? 0.6 : 1,
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
              }}
              disabled={pending === city}
              onClick={() => toggle(city)}
              aria-label={`${t("cityNotif.remove")} ${city}`}
            >
              {city} ✕
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
