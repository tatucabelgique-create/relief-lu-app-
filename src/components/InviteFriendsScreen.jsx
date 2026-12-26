import { useEffect, useState } from "react";
import { useI18n } from "../lib/i18n.jsx";
import { useBackClose } from "../lib/useBackClose";
import { getMyVouchers } from "../lib/vouchers";

const STEP_ICONS = ["🔗", "👤", "✅", "💶"];

// Écran "Parrainage", ouvert depuis la bannière de l'accueil Profil
// (AccountView.jsx) — même pattern plein écran que ReservationsModal/
// EconomiesScreen. Logique réelle (bons, octroi, RLS) côté
// db/schema-v48-referral-vouchers.sql ; "Voir les conditions complètes"
// ouvre LegalModal type="parrainage" (texte propre à relief.lu, pas une
// copie des conditions du vrai TGTG — adapté au fonctionnement réel ici :
// bon crédité uniquement au parrain, pas de date d'expiration, pas de
// restriction géographique).
export default function InviteFriendsScreen({ user, onBack, onOpenLegal }) {
  const { t } = useI18n();
  const requestBack = useBackClose(onBack);
  const [copied, setCopied] = useState(false);
  const [vouchers, setVouchers] = useState(null);
  const link = `${window.location.origin}${window.location.pathname}?ref=${user.id}`;

  useEffect(() => {
    getMyVouchers(user.id)
      .then(setVouchers)
      .catch(() => setVouchers([]));
  }, [user.id]);

  async function handleShare() {
    if (navigator.share) {
      try {
        await navigator.share({ text: t("referral.bannerText"), url: link });
        return;
      } catch {
        // Partage annulé par l'utilisateur — pas une erreur, rien à faire.
        return;
      }
    }
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Presse-papier indisponible (contexte non sécurisé, permission
      // refusée) — rien d'autre à proposer ici.
    }
  }

  const activeCount = vouchers?.filter((v) => v.status === "active").length ?? 0;
  const steps = [
    { title: t("referral.step1Title"), text: t("referral.step1Text") },
    { title: t("referral.step2Title"), text: t("referral.step2Text") },
    { title: t("referral.step3Title"), text: t("referral.step3Text") },
    { title: t("referral.step4Title"), text: t("referral.step4Text") },
  ];

  return (
    <div className="merchant-profile">
      <div className="merchant-profile-header">
        <button className="icon-circle" onClick={requestBack} aria-label="back">
          ←
        </button>
        <b>{t("referral.title")}</b>
        <span style={{ width: 38 }} />
      </div>
      <div className="bag-detail-body" style={{ paddingTop: 74 }}>
        <div
          style={{
            height: 180,
            borderRadius: 16,
            backgroundImage: "url('https://images.pexels.com/photos/8165323/pexels-photo-8165323.jpeg?auto=compress&cs=tinysrgb&w=800')",
            backgroundSize: "cover",
            backgroundPosition: "center",
            marginBottom: 16,
          }}
        />
        <h1 style={{ fontSize: 22 }}>{t("referral.heading")}</h1>
        <p className="page-sub">{t("referral.text")}</p>

        {vouchers !== null && activeCount > 0 && (
          <p className="reserve-row" style={{ marginBottom: 16 }}>
            <span>{t("referral.activeVouchers")}</span>
            <b className="figures" style={{ color: "var(--sage)" }}>
              {activeCount}
            </b>
          </p>
        )}

        <button className="btn block" style={{ width: "100%" }} onClick={handleShare}>
          {copied ? t("referral.copied") : t("referral.share")}
        </button>
        <button
          type="button"
          className="link-btn"
          style={{ display: "block", margin: "12px auto 0", background: "none", border: "none" }}
          onClick={() => onOpenLegal("parrainage")}
        >
          {t("referral.terms")}
        </button>

        <div className="divider" />
        <h2>{t("referral.howItWorks")}</h2>
        <div className="panel">
          {steps.map((step, i) => (
            <div key={i} style={{ display: "flex", gap: 12, alignItems: "flex-start", marginBottom: i < steps.length - 1 ? 16 : 0 }}>
              <span style={{ fontSize: 20 }}>{STEP_ICONS[i]}</span>
              <div>
                <b style={{ display: "block" }}>{step.title}</b>
                <p className="page-sub" style={{ margin: "2px 0 0" }}>
                  {step.text}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
