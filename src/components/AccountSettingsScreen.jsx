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
export default function AccountSettingsScreen({ user, onBack, onOpenLegal, onOpenInvite, onNavigate }) {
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
          <button className="profile-row" onClick={() => onNavigate("favorites")}>
            <span>{t("account.settingsNotifications")}</span>
            <span className="chevron">›</span>
          </button>
          <div className="profile-row" style={{ cursor: "default" }}>
            <span>{t("account.settingsLanguage")}</span>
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
            <span>{t("referral.bannerTitle")}</span>
            <span className="chevron">›</span>
          </button>
        </div>

        <h2 style={{ marginTop: 24 }}>{t("account.settingsHelpSection")}</h2>
        <div>
          <button className="profile-row" onClick={() => setSupportOpen(true)}>
            <span>{t("account.customerServiceTitle")}</span>
            <span className="chevron">›</span>
          </button>
        </div>

        <h2 style={{ marginTop: 24 }}>{t("account.settingsLegal")}</h2>
        <div>
          <button className="profile-row" onClick={() => onOpenLegal("mentions")}>
            <span>{t("account.settingsMentions")}</span>
            <span className="chevron">›</span>
          </button>
          <button className="profile-row" onClick={() => onOpenLegal("cguClients")}>
            <span>{t("account.settingsCgu")}</span>
            <span className="chevron">›</span>
          </button>
          <button className="profile-row" onClick={() => onOpenLegal("cguCommercants")}>
            <span>{t("account.settingsCguCommercants")}</span>
            <span className="chevron">›</span>
          </button>
          <button className="profile-row" onClick={() => onOpenLegal("confidentialite")}>
            <span>{t("account.settingsPrivacy")}</span>
            <span className="chevron">›</span>
          </button>
          <button className="profile-row" onClick={reopenCookieConsent}>
            <span>{t("account.settingsCookies")}</span>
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
