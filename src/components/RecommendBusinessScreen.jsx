import { useEffect, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker } from "react-leaflet";
import "../lib/leafletIcon"; // effet de bord : corrige les URLs d'icônes Leaflet par défaut (voir ce fichier)
import { useI18n } from "../lib/i18n.jsx";
import { useBackClose } from "../lib/useBackClose";
import { searchPlaces } from "../lib/geolocation";
import { submitBusinessRecommendation } from "../lib/businessRecommendations";

const REASON_KEYS = ["account.recommendReason1", "account.recommendReason2", "account.recommendReason3", "account.recommendReason4", "account.recommendReason5"];

// "Recommander un commerce", ouvert depuis la liste de l'accueil Profil
// (AccountView.jsx) — façon TGTG (captures fournies le 2026-12-26) :
// recherche libre (nom ou ville, via Photon — même lib/geolocation.js que
// LocationPicker.jsx) → fiche du lieu choisi (carte + nom + adresse) → une
// raison cliquable parmi une liste prédéfinie, qui envoie directement
// (pas de bouton "Envoyer" séparé — le choix de la raison EST l'envoi).
// "Autre" ouvre un petit champ texte, seul cas où une saisie est nécessaire.
// Stocké pour l'équipe business dev (voir
// db/schema-v49-business-recommendations.sql), pas de retour visible au
// client au-delà de la confirmation. Chargé à la demande par AccountView
// (lazy) — embarque Leaflet, voir lib/leafletIcon.js pour pourquoi.
export default function RecommendBusinessScreen({ user, onBack }) {
  const { t } = useI18n();
  const requestBack = useBackClose(onBack);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState(null); // { label, name, address, lat, lng }
  const [sendingReason, setSendingReason] = useState(null);
  const [otherOpen, setOtherOpen] = useState(false);
  const [otherText, setOtherText] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const debounceRef = useRef(null);

  useEffect(() => {
    if (!query.trim() || selected) {
      setResults([]);
      return;
    }
    setSearching(true);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setResults(await searchPlaces(query));
      setSearching(false);
    }, 300);
    return () => clearTimeout(debounceRef.current);
  }, [query, selected]);

  function handlePick(place) {
    setSelected(place);
    setQuery(place.label);
    setResults([]);
  }

  function handleChangeQuery(value) {
    setQuery(value);
    if (selected) setSelected(null); // une nouvelle frappe invalide la sélection précédente
  }

  async function sendReason(reasonText) {
    setSendingReason(reasonText);
    setError("");
    try {
      await submitBusinessRecommendation(user.id, { businessName: selected.name, lat: selected.lat, lng: selected.lng, message: reasonText });
      setSent(true);
    } catch (err) {
      setError(err.message || t("account.recommendError"));
    }
    setSendingReason(null);
  }

  async function handleOtherSubmit() {
    if (!otherText.trim()) return;
    await sendReason(otherText.trim());
  }

  return (
    <div className="merchant-profile">
      <div className="merchant-profile-header">
        <button className="icon-circle" onClick={requestBack} aria-label="back">
          ←
        </button>
        <b>{t("account.recommendTitle")}</b>
        <span style={{ width: 38 }} />
      </div>
      <div className="bag-detail-body" style={{ paddingTop: 74 }}>
        {sent ? (
          <p className="success-msg">{t("account.recommendSent")}</p>
        ) : (
          <>
            <p className="page-sub">{t("account.recommendHint")}</p>

            <div className="location-search-field">
              <span className="location-search-icon">🔍</span>
              <input
                type="text"
                value={query}
                onChange={(e) => handleChangeQuery(e.target.value)}
                placeholder={t("account.recommendSearchPlaceholder")}
              />
            </div>

            {query.trim() && !selected && (
              <div className="location-results" style={{ position: "static", marginTop: 6 }}>
                {searching && <div className="location-row location-row-muted">…</div>}
                {!searching &&
                  results.map((r) => (
                    <button key={r.label} className="location-row" onClick={() => handlePick(r)}>
                      <span className="location-row-icon">📍</span>
                      <span className="location-row-label">{r.label}</span>
                    </button>
                  ))}
                {!searching && !results.length && <div className="location-row location-row-muted">{t("location.noResults")}</div>}
              </div>
            )}

            {selected && (
              <>
                <div className="map-container" style={{ height: 180, marginTop: 14 }}>
                  <MapContainer center={[selected.lat, selected.lng]} zoom={15} scrollWheelZoom={false} dragging={false} style={{ width: "100%", height: "100%" }}>
                    <TileLayer
                      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                    />
                    <Marker position={[selected.lat, selected.lng]} />
                  </MapContainer>
                </div>
                <div className="panel" style={{ marginTop: 0, borderTopLeftRadius: 0, borderTopRightRadius: 0 }}>
                  <b style={{ display: "block", fontFamily: "'Fraunces', serif", fontSize: 17 }}>{selected.name}</b>
                  {selected.address && (
                    <span className="page-sub" style={{ margin: 0 }}>
                      {selected.address}
                    </span>
                  )}
                </div>

                <h2 style={{ marginTop: 24 }}>
                  {t("account.recommendQuestionPrefix")} {selected.name} {t("account.recommendQuestionSuffix")}
                </h2>

                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {REASON_KEYS.map((key) => (
                    <button
                      key={key}
                      className="btn secondary"
                      style={{ borderRadius: 100, textAlign: "center", lineHeight: 1.35 }}
                      disabled={!!sendingReason}
                      onClick={() => sendReason(t(key))}
                    >
                      {sendingReason === t(key) ? t("account.recommendSending") : t(key)}
                    </button>
                  ))}

                  {!otherOpen ? (
                    <button className="btn secondary" style={{ borderRadius: 100, textAlign: "center" }} disabled={!!sendingReason} onClick={() => setOtherOpen(true)}>
                      {t("account.recommendReasonOther")}
                    </button>
                  ) : (
                    <div className="field" style={{ marginTop: 4 }}>
                      <textarea value={otherText} onChange={(e) => setOtherText(e.target.value)} placeholder={t("account.recommendOtherPlaceholder")} />
                      <button className="btn" style={{ width: "100%", marginTop: 8 }} disabled={!!sendingReason || !otherText.trim()} onClick={handleOtherSubmit}>
                        {sendingReason ? t("account.recommendSending") : t("account.recommendOtherSubmit")}
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
            {error && <p className="error-msg">{error}</p>}
          </>
        )}
      </div>
    </div>
  );
}
