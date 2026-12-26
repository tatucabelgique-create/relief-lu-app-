import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useI18n } from "../lib/i18n.jsx";
import { getMyReservations } from "../lib/reservations";
import { formatPickupWindow } from "./BagCard.jsx";
import { displayPriceCents } from "../lib/pricing.js";
import { CO2_KG_PER_BAG } from "../lib/impact.js";
import AuthPrompt from "./AuthPrompt.jsx";
import ReservationsModal from "./ReservationsModal.jsx";
import EconomiesScreen from "./EconomiesScreen.jsx";
import AccountSettingsScreen from "./AccountSettingsScreen.jsx";
import InviteFriendsScreen from "./InviteFriendsScreen.jsx";
import AccountDetailsScreen from "./AccountDetailsScreen.jsx";
import PaymentMethodsScreen from "./PaymentMethodsScreen.jsx";
import CustomerServiceScreen from "./CustomerServiceScreen.jsx";
import ReviewForm from "./ReviewForm.jsx";
import ProfileLegalIntro from "./ProfileLegalIntro.jsx";

const LEGAL_INTRO_KEY = "relief-profile-legal-intro-seen";

// Chargé à la demande : embarque Leaflet (carte), à ne pas ajouter au bundle
// principal pour un écran rarement ouvert — même raison que MapView.jsx/
// MerchantProfile.jsx (voir lib/leafletIcon.js).
const RecommendBusinessScreen = lazy(() => import("./RecommendBusinessScreen.jsx"));

// Garder synchronisé avec "version" dans package.json — juste un texte
// affiché en bas du Profil (façon TGTG), pas d'injection automatique à la
// build pour un simple repère visuel.
const APP_VERSION = "0.1.0";

// Équivalences couramment citées (mêmes réserves que CO2_KG_PER_BAG dans
// lib/impact.js : ordres de grandeur approximatifs, pas des mesures
// précises) pour rendre le total de CO2e évité par CE client plus concret,
// façon TGTG ("Votre impact"). Icônes en ligne, même esprit que BottomNav.jsx.
const EQUIVALENCES = [
  {
    labelKey: "account.impact.shower",
    kgPerUnit: 0.5,
    unitKey: "account.impact.hoursUnit",
    icon: (
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--sage)" strokeWidth="1.6">
        <path d="M5 9h13a1 1 0 0 1 1 1v1H4v-1a1 1 0 0 1 1-1z" />
        <path d="M6 9V6a3 3 0 0 1 5-2.2" strokeLinecap="round" />
        <path d="M6 14v5M10 14v5M14 14v5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    labelKey: "account.impact.car",
    kgPerUnit: 0.17,
    unitKey: null,
    unitSuffix: " km",
    icon: (
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--sage)" strokeWidth="1.6">
        <path d="M3 13l1.5-5h15L21 13" strokeLinejoin="round" />
        <path d="M3 13v5h18v-5" strokeLinejoin="round" />
        <circle cx="7" cy="18" r="1.6" />
        <circle cx="17" cy="18" r="1.6" />
      </svg>
    ),
  },
  {
    labelKey: "account.impact.phone",
    kgPerUnit: 0.005,
    unitKey: "account.impact.chargesUnit",
    icon: (
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--sage)" strokeWidth="1.6">
        <rect x="7" y="2" width="10" height="20" rx="2" />
        <path d="M11 6h2" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    labelKey: "account.impact.bulb",
    kgPerUnit: 0.003,
    unitKey: "account.impact.hoursUnit",
    icon: (
      <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="var(--sage)" strokeWidth="1.6">
        <path d="M9 18h6M10 21h4" strokeLinecap="round" />
        <path d="M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.9v.2h5v-.2c0-.8.4-1.5 1-1.9A6 6 0 0 0 12 3z" />
      </svg>
    ),
  },
];

// Accueil Profil (façon TGTG, voir captures fournies le 2026-12-26) : stats,
// dernière commande + lien "Voir tout", bannière de parrainage, impact CO2
// personnel, puis la liste "Toutes les commandes / Détails du compte /
// Recommander un commerce / Service client" directement sur cet écran (pas
// derrière la roue crantée, qui reste un chantier séparé). Écrans secondaires
// gérés en state local ici, même pattern que PublicView.jsx avec BagDetail/
// MerchantProfile.
export default function AccountView({ user, onOpenLegal, onNavigate }) {
  const { lang, t } = useI18n();
  const [reservations, setReservations] = useState(null);
  const [screen, setScreen] = useState(null); // null | "reservations" | "economies" | "settings" | "invite" | "details" | "paymentCards" | "recommend" | "support"
  const [reviewing, setReviewing] = useState(null);
  const [impactIndex, setImpactIndex] = useState(0);
  const [legalIntroSeen, setLegalIntroSeen] = useState(
    () => typeof window !== "undefined" && window.localStorage.getItem(LEGAL_INTRO_KEY) === "1"
  );

  async function refresh() {
    if (user) setReservations(await getMyReservations(user.id));
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const paid = useMemo(() => (reservations || []).filter((r) => r.payment_status === "paid"), [reservations]);

  const merchantsCount = useMemo(() => new Set(paid.map((r) => r.bags?.merchant_id).filter(Boolean)).size, [paid]);

  const totalSavedCents = useMemo(() => {
    let sum = 0;
    for (const r of paid) {
      const bag = r.bags;
      if (!bag) continue;
      const paidCents = displayPriceCents(bag.price_cents || 0, bag.merchants?.waive_service_fee);
      const hasDiscount = bag.original_price_cents && bag.original_price_cents > bag.price_cents;
      if (hasDiscount) sum += Math.max(0, bag.original_price_cents - paidCents);
    }
    return sum;
  }, [paid]);

  const unitsSaved = useMemo(() => paid.reduce((sum, r) => sum + (r.quantity || 0), 0), [paid]);
  const co2SavedKg = Math.round(unitsSaved * CO2_KG_PER_BAG);

  const latest = reservations?.[0];
  const latestReview = latest && (Array.isArray(latest.reviews) ? latest.reviews[0] : latest.reviews);

  if (!legalIntroSeen) {
    return (
      <ProfileLegalIntro
        onOpenLegal={onOpenLegal}
        onContinue={() => {
          window.localStorage.setItem(LEGAL_INTRO_KEY, "1");
          setLegalIntroSeen(true);
        }}
      />
    );
  }

  if (!user) {
    return (
      <div>
        <h1 className="page-title">{t("nav.bottom.account")}</h1>
        <div className="panel">
          <AuthPrompt view="account" />
        </div>
      </div>
    );
  }

  if (reservations === null) {
    return <p className="page-sub">{t("public.loading")}</p>;
  }

  const eq = EQUIVALENCES[impactIndex];
  const eqValue = co2SavedKg > 0 ? Math.max(1, Math.round(co2SavedKg / eq.kgPerUnit)) : 0;
  const eqUnitWord = eq.unitKey ? t(eq.unitKey) + (eqValue > 1 ? "s" : "") : "";

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}>
        <h1 className="page-title" style={{ marginBottom: 0 }}>
          {t("nav.bottom.account")}
        </h1>
        <button
          className="icon-circle"
          style={{ background: "var(--navy-3)" }}
          onClick={() => setScreen("settings")}
          aria-label={t("account.settingsTitle")}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button>
      </div>

      <div className="stat-grid">
        <button className="stat-card" style={{ textAlign: "left", border: "none", cursor: "pointer", font: "inherit", color: "inherit" }} onClick={() => setScreen("reservations")}>
          <div className="stat-value">{paid.length}</div>
          <div className="stat-label">{t("account.statCommands")}</div>
        </button>
        <button className="stat-card" style={{ textAlign: "left", border: "none", cursor: "pointer", font: "inherit", color: "inherit" }} onClick={() => setScreen("reservations")}>
          <div className="stat-value">{merchantsCount}</div>
          <div className="stat-label">{t("account.statMerchants")}</div>
        </button>
        <button className="stat-card" style={{ textAlign: "left", border: "none", cursor: "pointer", font: "inherit", color: "inherit" }} onClick={() => setScreen("economies")}>
          <div className="stat-value">{(totalSavedCents / 100).toFixed(2)} €</div>
          <div className="stat-label">{t("account.statSaved")}</div>
        </button>
      </div>

      {latest && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginTop: 24, marginBottom: 10 }}>
            <h2 style={{ margin: 0 }}>{t("account.yourOrders")}</h2>
            <button type="button" className="link-btn" style={{ background: "none", border: "none" }} onClick={() => setScreen("reservations")}>
              {t("account.seeAll")}
            </button>
          </div>
          <div className="panel">
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div className="merchant-logo" style={{ position: "relative", width: 48, height: 48, flexShrink: 0 }}>
                {latest.bags?.merchants?.logo_url ? (
                  <img src={latest.bags.merchants.logo_url} alt="" loading="lazy" />
                ) : (
                  <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "var(--navy-3)", borderRadius: "100%", fontSize: 20 }}>
                    🏪
                  </div>
                )}
                {latest.bags?.merchants?.verified && (
                  <span
                    style={{
                      position: "absolute",
                      right: -2,
                      bottom: -2,
                      width: 16,
                      height: 16,
                      borderRadius: "100%",
                      background: "var(--sage)",
                      color: "var(--navy)",
                      fontSize: 10,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      border: "2px solid var(--navy-2)",
                    }}
                  >
                    ✓
                  </span>
                )}
              </div>
              <div style={{ flex: 1 }}>
                <b style={{ display: "block", fontFamily: "'Fraunces', serif" }}>{latest.bags?.merchants?.business_name}</b>
                <span className="page-sub" style={{ margin: 0, fontSize: 12 }}>
                  {formatPickupWindow(latest.bags?.pickup_start, latest.bags?.pickup_end, lang)}
                </span>
                {latest.payment_status === "paid" &&
                  (latestReview ? (
                    <div className="stars" style={{ marginTop: 4 }}>
                      {"★".repeat(latestReview.rating)}
                      {"☆".repeat(5 - latestReview.rating)}
                    </div>
                  ) : (
                    <button
                      className="stars"
                      style={{ marginTop: 4, background: "none", border: "none", padding: 0, cursor: "pointer" }}
                      onClick={() => setReviewing(latest)}
                      aria-label={t("review.leaveOne")}
                    >
                      {"☆☆☆☆☆"}
                    </button>
                  ))}
              </div>
            </div>
          </div>
        </>
      )}

      <button
        className="card"
        style={{ width: "100%", padding: 0, marginTop: 20, marginBottom: 20, cursor: "pointer", border: "none", font: "inherit", color: "inherit", textAlign: "left", overflow: "hidden" }}
        onClick={() => setScreen("invite")}
      >
        <div style={{ padding: 16 }}>
          <span className="pill-base" style={{ background: "rgba(232,163,61,0.18)", color: "var(--honey)", marginBottom: 10 }}>
            {t("referral.bannerBadge")}
          </span>
          <h3 style={{ margin: "4px 0 6px", textTransform: "uppercase", fontSize: 19 }}>{t("referral.bannerHeading")}</h3>
          <p className="page-sub" style={{ margin: 0 }}>
            {t("referral.bannerText")}
          </p>
        </div>
        <div
          style={{
            // Ratio exact de la photo (800×533) plutôt qu'une hauteur fixe —
            // une hauteur fixe sur une largeur variable ne correspond jamais
            // au ratio réel de l'image, donc "cover" rogne le haut/le bas à
            // chaque fois, plus ou moins fort selon la largeur d'écran
            // (retour utilisateur : "coupée sur tous les supports"). Avec le
            // bon ratio, cover n'a plus besoin de rogner quoi que ce soit.
            aspectRatio: "800 / 533",
            backgroundImage: "url('https://images.pexels.com/photos/8165323/pexels-photo-8165323.jpeg?auto=compress&cs=tinysrgb&w=800')",
            backgroundSize: "cover",
            backgroundPosition: "center",
            position: "relative",
          }}
        >
          <span
            style={{
              position: "absolute",
              right: 14,
              bottom: 14,
              width: 40,
              height: 40,
              borderRadius: "100%",
              background: "var(--honey)",
              color: "var(--navy)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 18,
            }}
          >
            →
          </span>
        </div>
      </button>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
        <h2 style={{ margin: 0 }}>{t("account.yourImpact")}</h2>
      </div>
      <div className="panel">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div>
            <div className="page-sub" style={{ margin: 0, fontWeight: 700, color: "var(--paper)" }}>
              {t("account.co2Avoided")}
            </div>
            <div style={{ fontSize: 28, fontWeight: 700, color: "var(--sage)" }}>{co2SavedKg} kg</div>
            <div className="page-sub" style={{ margin: "8px 0 0" }}>
              {t("account.equivalentTo")}
            </div>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <button
              className="icon-circle"
              style={{ background: "var(--navy-3)", width: 30, height: 30, fontSize: 14 }}
              disabled={impactIndex === 0}
              onClick={() => setImpactIndex((i) => Math.max(0, i - 1))}
              aria-label="previous"
            >
              ‹
            </button>
            <div style={{ textAlign: "center", minWidth: 110 }}>
              {eq.icon}
              <div style={{ fontWeight: 700, marginTop: 4 }}>
                {eqValue} {eq.unitSuffix || eqUnitWord}
              </div>
              <div className="page-sub" style={{ margin: 0, fontSize: 12 }}>
                {t(eq.labelKey)}
              </div>
            </div>
            <button
              className="icon-circle"
              style={{ background: "var(--navy-3)", width: 30, height: 30, fontSize: 14 }}
              disabled={impactIndex === EQUIVALENCES.length - 1}
              onClick={() => setImpactIndex((i) => Math.min(EQUIVALENCES.length - 1, i + 1))}
              aria-label="next"
            >
              ›
            </button>
          </div>
        </div>
        <div style={{ display: "flex", justifyContent: "center", gap: 6, marginTop: 14 }}>
          {EQUIVALENCES.map((_, i) => (
            <span
              key={i}
              style={{ width: 6, height: 6, borderRadius: "100%", background: i === impactIndex ? "var(--honey)" : "rgba(239,230,211,0.25)" }}
            />
          ))}
        </div>
      </div>

      <div style={{ marginTop: 20 }}>
        <button className="profile-row" style={{ marginTop: 0 }} onClick={() => setScreen("reservations")}>
          <span style={{ textAlign: "left" }}>
            <b style={{ display: "block" }}>{t("account.allOrders")}</b>
            <span className="page-sub" style={{ margin: 0 }}>
              {paid.length} {t("account.statCommands")}
            </span>
          </span>
          <span className="chevron">›</span>
        </button>
        <button className="profile-row" onClick={() => setScreen("details")}>
          <span>{t("account.detailsTitle")}</span>
          <span className="chevron">›</span>
        </button>
        <button className="profile-row" onClick={() => setScreen("recommend")}>
          <span>{t("account.recommendTitle")}</span>
          <span className="chevron">›</span>
        </button>
        <button className="profile-row" onClick={() => setScreen("support")}>
          <span>{t("account.customerServiceTitle")}</span>
          <span className="chevron">›</span>
        </button>
      </div>

      <p className="page-sub" style={{ textAlign: "center", marginTop: 20 }}>
        Version {APP_VERSION}
      </p>

      {screen === "reservations" && <ReservationsModal reservations={reservations} onRefresh={refresh} onBack={() => setScreen(null)} />}
      {screen === "economies" && <EconomiesScreen reservations={reservations} onBack={() => setScreen(null)} />}
      {screen === "settings" && (
        <AccountSettingsScreen
          user={user}
          onOpenInvite={() => setScreen("invite")}
          onOpenDetails={() => setScreen("details")}
          onOpenPaymentCards={() => setScreen("paymentCards")}
          onNavigate={onNavigate}
          onBack={() => setScreen(null)}
        />
      )}
      {screen === "invite" && <InviteFriendsScreen user={user} onOpenLegal={onOpenLegal} onBack={() => setScreen(null)} />}
      {screen === "details" && <AccountDetailsScreen user={user} onBack={() => setScreen(null)} />}
      {screen === "paymentCards" && <PaymentMethodsScreen onBack={() => setScreen(null)} />}
      {screen === "recommend" && (
        <Suspense fallback={null}>
          <RecommendBusinessScreen user={user} onBack={() => setScreen(null)} />
        </Suspense>
      )}
      {screen === "support" && <CustomerServiceScreen user={user} onBack={() => setScreen(null)} />}
      <ReviewForm reservation={reviewing} onClose={() => setReviewing(null)} onSubmitted={refresh} />
    </div>
  );
}
