import { useI18n } from "../lib/i18n.jsx";
import { reopenCookieConsent } from "./CookieConsent.jsx";

// Page affichée une seule fois, au tout premier clic sur l'onglet Profil
// (peu importe si l'utilisateur est connecté ou non) — jamais revue ensuite
// sur cet appareil (flag localStorage posé par AccountView.jsx). Demandé
// explicitement par l'utilisateur après deux essais précédents (pastille en
// pied de page, puis bloc permanent sur l'écran Profil) : "comme une page où
// tu sélectionnes ton choix - comme une première connexion".
export default function ProfileLegalIntro({ onOpenLegal, onContinue }) {
  const { t } = useI18n();

  return (
    <div>
      <h1 className="page-title">{t("account.legalIntroTitle")}</h1>
      <div className="panel">
        <p className="desc">{t("account.legalIntroText")}</p>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 24 }}>
          <button className="btn secondary small" onClick={() => onOpenLegal("mentions")}>
            {t("account.settingsMentions")}
          </button>
          <button className="btn secondary small" onClick={() => onOpenLegal("cguClients")}>
            {t("account.settingsCgu")}
          </button>
          <button className="btn secondary small" onClick={() => onOpenLegal("cguCommercants")}>
            {t("account.settingsCguCommercants")}
          </button>
          <button className="btn secondary small" onClick={() => onOpenLegal("confidentialite")}>
            {t("account.settingsPrivacy")}
          </button>
          <button className="btn secondary small" onClick={reopenCookieConsent}>
            {t("account.settingsCookies")}
          </button>
        </div>
        <button className="btn" style={{ width: "100%" }} onClick={onContinue}>
          {t("account.legalIntroContinue")}
        </button>
      </div>
    </div>
  );
}
