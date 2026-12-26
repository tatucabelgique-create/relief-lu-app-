import { useState } from "react";
import { useI18n } from "../lib/i18n.jsx";
import { logout } from "../lib/auth";
import { reopenCookieConsent } from "./CookieConsent.jsx";
import { useBackClose } from "../lib/useBackClose";
import CustomerServiceScreen from "./CustomerServiceScreen.jsx";

// Écran "Gestion de compte", ouvert depuis la roue crantée de l'accueil
// Profil (AccountView.jsx) — regroupe ce qui vivait avant dans Header.jsx
// (se déconnecter, langue) ou uniquement dans le pied de page (liens
// légaux)/BottomNav (aide), pour que ce soit atteignable depuis l'onglet
// Profil comme chez TGTG. "Notifications" renvoie vers l'onglet Favoris
// (CityNotifications.jsx y vit déjà, pas dupliqué ici) plutôt que d'ouvrir
// un sous-écran de plus — même logique de réutilisation que pour les liens
// légaux, déjà présents ailleurs.
function RowLabel({ icon, text }) {
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <span aria-hidden="true">{icon}</span>
      {text}
    </span>
  );
}

export default function AccountSettingsScreen({ user, onBack, onOpenInvite, onOpenDetails, onOpenPaymentCards, onOpenLegal, onNavigate }) {
  const { lang, setLang, t } = useI18n();
  const requestBack = useBackClose(onBack);
  const [supportOpen, setSupportOpen] = useState(false);

  return (
    <div className="merchant-profile">
      <div className="merchant-profile-header">
        <button className="icon-circle" onClick={requestBack} aria-label="back">
          ←
        </button>
        <b>{t("account.settingsTitle")}</b>
        <span style={{ width: 38 }} />
      </div>
      <div className="bag-detail-body" style={{ paddingTop: 74 }}>
        <h2>{t("account.settingsPreferences")}</h2>
        <div>
          <button className="profile-row" onClick={onOpenDetails}>
            <RowLabel icon="👤" text={t("account.detailsTitle")} />
            <span className="chevron">›</span>
          </button>
          <button className="profile-row" onClick={onOpenPaymentCards}>
            <RowLabel icon="💳" text={t("account.settingsPaymentCards")} />
            <span className="chevron">›</span>
          </button>
          <div className="profile-row disabled">
            <RowLabel icon="🎟️" text={t("account.settingsBons")} />
            <span className="soon-tag">{t("account.settingsBonsSoon")}</span>
          </div>
          <button className="profile-row" onClick={() => onNavigate("favorites")}>
            <RowLabel icon="🔔" text={t("account.settingsNotifications")} />
            <span className="chevron">›</span>
          </button>
          <div className="profile-row" style={{ cursor: "default" }}>
            <RowLabel icon="🌐" text={t("account.settingsLanguage")} />
            <div className="langs">
              {["fr", "de", "en"].map((l) => (
                <button key={l} className={lang === l ? "active" : ""} onClick={() => setLang(l)}>
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </div>

        <h2 style={{ marginTop: 24 }}>{t("referral.title")}</h2>
        <div>
          <button className="profile-row" onClick={onOpenInvite}>
            <RowLabel icon="🎁" text={t("referral.bannerTitle")} />
            <span className="chevron">›</span>
          </button>
        </div>

        <h2 style={{ marginTop: 24 }}>{t("account.settingsHelpSection")}</h2>
        <div>
          <button className="profile-row" onClick={() => setSupportOpen(true)}>
            <RowLabel icon="💬" text={t("account.customerServiceTitle")} />
            <span className="chevron">›</span>
          </button>
        </div>

        <h2 style={{ marginTop: 24 }}>{t("account.settingsLegal")}</h2>
        <div>
          <button className="profile-row" onClick={() => onOpenLegal("mentions")}>
            <RowLabel icon="📜" text={t("account.settingsMentions")} />
            <span className="chevron">›</span>
          </button>
          <button className="profile-row" onClick={() => onOpenLegal("cguClients")}>
            <RowLabel icon="📜" text={t("account.settingsCgu")} />
            <span className="chevron">›</span>
          </button>
          <button className="profile-row" onClick={() => onOpenLegal("cguCommercants")}>
            <RowLabel icon="📜" text={t("account.settingsCguCommercants")} />
            <span className="chevron">›</span>
          </button>
          <button className="profile-row" onClick={() => onOpenLegal("confidentialite")}>
            <RowLabel icon="📜" text={t("account.settingsPrivacy")} />
            <span className="chevron">›</span>
          </button>
          <button className="profile-row" onClick={reopenCookieConsent}>
            <RowLabel icon="🍪" text={t("account.settingsCookies")} />
            <span className="chevron">›</span>
          </button>
        </div>

        <h2 style={{ marginTop: 24 }}>{t("account.settingsAccount")}</h2>
        <div>
          <button className="btn secondary" style={{ width: "100%" }} onClick={logout}>
            {t("account.logout")}
          </button>
        </div>
      </div>
      {supportOpen && <CustomerServiceScreen user={user} onBack={() => setSupportOpen(false)} />}
    </div>
  );
}
