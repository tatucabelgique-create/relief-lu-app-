import { useState } from "react";
import { useI18n } from "../lib/i18n.jsx";
import { useBackClose } from "../lib/useBackClose";

// Écran "Bons" (façon TGTG : onglets Cadeaux Spéciaux / Réductions),
// ouvert depuis Gestion de compte. Implémenté visuellement mais la ligne
// d'accès dans AccountSettingsScreen.jsx reste grisée "Bientôt disponible"
// tant que les deux concepts réels (cadeau spécial lié à un panier
// commerçant, code promo saisissable) ne sont pas branchés côté backend —
// aucun des deux n'existe aujourd'hui dans le modèle de données relief.lu,
// contrairement au bon de parrainage (voir InviteFriendsScreen.jsx/vouchers.js)
// qui lui est déjà réel et crédité automatiquement.
const HOW_ITEMS = [
  { icon: "🏷️", titleKey: "bons.how1Title", textKey: "bons.how1Text" },
  { icon: "🎁", titleKey: "bons.how2Title", textKey: "bons.how2Text" },
  { icon: "🏷️", titleKey: "bons.how3Title", textKey: "bons.how3Text" },
  { icon: "🔨", titleKey: "bons.how4Title", textKey: "bons.how4Text" },
  { icon: "⏱️", titleKey: "bons.how5Title", textKey: "bons.how5Text" },
];

export default function BonsScreen({ onBack }) {
  const { t } = useI18n();
  const requestBack = useBackClose(onBack);
  const [tab, setTab] = useState("gifts");
  const [addOpen, setAddOpen] = useState(false);
  const [code, setCode] = useState("");

  return (
    <div className="merchant-profile">
      <div className="merchant-profile-header">
        <button className="icon-circle" onClick={requestBack} aria-label="back">
          ←
        </button>
        <b>{t("bons.title")}</b>
        <button
          className="icon-circle"
          style={{ background: "var(--sage)", color: "var(--navy)", fontSize: 20 }}
          onClick={() => setAddOpen(true)}
          aria-label="add"
        >
          +
        </button>
      </div>
      <div className="bag-detail-body" style={{ paddingTop: 74 }}>
        <div className="pill-tabs">
          <button className={tab === "gifts" ? "active" : ""} onClick={() => setTab("gifts")}>
            {t("bons.tabGifts")}
          </button>
          <button className={tab === "discounts" ? "active" : ""} onClick={() => setTab("discounts")}>
            {t("bons.tabDiscounts")}
          </button>
        </div>

        {tab === "gifts" ? (
          <>
            <div className="bons-empty-illustration">🎁</div>
            <p className="bons-empty-title">{t("bons.giftsEmptyTitle")}</p>
            <p className="bons-empty-text">{t("bons.giftsEmptyText")}</p>
            <div className="panel">
              <h2>{t("bons.howItWorks")}</h2>
              {HOW_ITEMS.map((item) => (
                <div className="bons-how-item" key={item.titleKey}>
                  <div className="bons-how-icon">{item.icon}</div>
                  <div>
                    <b>{t(item.titleKey)}</b>
                    <p>{t(item.textKey)}</p>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="bons-empty-illustration">🎟️</div>
            <p className="bons-empty-title">{t("bons.discountsEmptyTitle")}</p>
            <p className="bons-empty-text">{t("bons.discountsEmptyText")}</p>
          </>
        )}
      </div>

      {addOpen && (
        <div className="overlay overlay-above-sheet open">
          <div className="modal">
            <button
              className="close"
              onClick={() => {
                setAddOpen(false);
                setCode("");
              }}
              aria-label="close"
            >
              ✕
            </button>
            <h2>{t("bons.addTitle")}</h2>
            <div className="field" style={{ marginTop: 10 }}>
              <input
                placeholder={t("bons.addPlaceholder")}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
            <button className="btn" style={{ width: "100%" }} disabled={!code.trim()}>
              {t("bons.addSubmit")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
