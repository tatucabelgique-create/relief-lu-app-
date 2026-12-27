import { useState } from "react";
import { useI18n } from "../lib/i18n.jsx";

// Bandeau "Épuisé ? Recevoir une notification" en haut de Favoris, façon
// TGTG (captures fournies le 2026-12-27) — ouvre un écran explicatif au
// clic. Pur contenu statique pour l'instant : le bouton 🔔 par favori
// épuisé existe déjà ailleurs (NotificationToggle.jsx/CityNotifications.jsx
// gèrent déjà l'abonnement push côté ville) ; ce bandeau+écran ne fait que
// présenter/annoncer la fonctionnalité, rien de plus demandé pour l'instant.
export default function RestockNotifyBanner() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [closing, setClosing] = useState(false);

  function requestClose() {
    if (closing) return;
    setClosing(true);
    setTimeout(() => {
      setOpen(false);
      setClosing(false);
    }, 220);
  }

  const STEPS = [
    { icon: "🤍", titleKey: "restockNotify.step1Title", textKey: "restockNotify.step1Text" },
    { icon: "🔔", titleKey: "restockNotify.step2Title", textKey: "restockNotify.step2Text" },
    { icon: "✉️", titleKey: "restockNotify.step3Title", textKey: "restockNotify.step3Text" },
    { icon: "⏳", titleKey: "restockNotify.step4Title", textKey: "restockNotify.step4Text" },
  ];

  return (
    <>
      <button
        className="card"
        style={{ width: "100%", textAlign: "left", border: "none", font: "inherit", color: "inherit", padding: 20, marginBottom: 20, background: "linear-gradient(135deg, rgba(232,163,61,0.22), rgba(232,163,61,0.06))" }}
        onClick={() => setOpen(true)}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
          <b style={{ fontFamily: "'Fraunces', serif", fontSize: 18, lineHeight: 1.3 }}>{t("restockNotify.bannerTitle")}</b>
          <span className="pill-base" style={{ background: "rgba(232,163,61,0.18)", color: "var(--honey)", flexShrink: 0 }}>
            {t("restockNotify.badgeNew")}
          </span>
        </div>
        <p className="page-sub" style={{ margin: "8px 0 0", maxWidth: "80%" }}>{t("restockNotify.bannerText")}</p>
        <span
          style={{
            display: "flex", alignItems: "center", justifyContent: "center",
            width: 36, height: 36, borderRadius: "100%", background: "var(--honey)", color: "var(--navy)",
            marginTop: 10, fontSize: 16,
          }}
        >
          →
        </span>
      </button>

      {open && (
        <div className={`overlay ${closing ? "closing" : "open"}`}>
          <div className="modal" style={{ maxHeight: "85vh", overflowY: "auto", textAlign: "left" }}>
            <button className="close" onClick={requestClose} aria-label="close">
              ✕
            </button>
            <h2>{t("restockNotify.title")}</h2>
            {STEPS.map((step) => (
              <div className="bons-how-item" key={step.titleKey}>
                <div className="bons-how-icon">{step.icon}</div>
                <div>
                  <b>{t(step.titleKey)}</b>
                  <p>{t(step.textKey)}</p>
                </div>
              </div>
            ))}
            <button className="btn" style={{ width: "100%", marginTop: 10 }} onClick={requestClose}>
              {t("restockNotify.ok")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
