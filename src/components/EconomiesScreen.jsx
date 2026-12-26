import { useMemo, useState } from "react";
import { useI18n } from "../lib/i18n.jsx";
import { useBackClose } from "../lib/useBackClose";
import { displayPriceCents } from "../lib/pricing.js";

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

// Regroupe les réservations payées par mois, avec le "normal" récupéré
// depuis bags.original_price_cents (v5) quand il est renseigné (sinon le
// prix payé lui-même, pour qu'une ligne sans remise n'apparaisse jamais
// comme une économie négative).
function groupByMonth(reservations) {
  const groups = {};
  for (const r of reservations) {
    if (r.payment_status !== "paid" || !r.bags) continue;
    const bag = r.bags;
    const key = monthKey(new Date(r.created_at));
    if (!groups[key]) groups[key] = { key, date: new Date(r.created_at), count: 0, paidCents: 0, savedCents: 0 };
    const g = groups[key];
    const paidCents = displayPriceCents(bag.price_cents || 0, bag.merchants?.waive_service_fee);
    const hasDiscount = bag.original_price_cents && bag.original_price_cents > bag.price_cents;
    const savedCents = hasDiscount ? Math.max(0, bag.original_price_cents - paidCents) : 0;
    g.count += 1;
    g.paidCents += paidCents;
    g.savedCents += savedCents;
  }
  return Object.values(groups).sort((a, b) => b.date - a.date);
}

const LOCALE_BY_LANG = { fr: "fr-FR", de: "de-DE", en: "en-GB" };

// Écran plein écran ouvert depuis la stat "Économisé" de l'accueil Profil
// (AccountView.jsx) — même pattern .merchant-profile + useBackClose que
// ReservationsModal.jsx, navigateur mois par mois façon TGTG.
export default function EconomiesScreen({ reservations, onBack }) {
  const { lang, t } = useI18n();
  const requestBack = useBackClose(onBack);
  const groups = useMemo(() => groupByMonth(reservations), [reservations]);
  const [index, setIndex] = useState(0);
  const totalSavedCents = useMemo(() => groups.reduce((sum, g) => sum + g.savedCents, 0), [groups]);

  const current = groups[index];
  const monthLabel = current
    ? current.date.toLocaleDateString(LOCALE_BY_LANG[lang] || "fr-FR", { month: "long", year: "numeric" })
    : "";

  return (
    <div className="merchant-profile">
      <div className="merchant-profile-header">
        <button className="icon-circle" onClick={requestBack} aria-label="back">
          ←
        </button>
        <b>{t("account.economiesTitle")}</b>
        <span style={{ width: 38 }} />
      </div>
      <div className="bag-detail-body" style={{ paddingTop: 74 }}>
        {!groups.length ? (
          <p className="page-sub">{t("account.economiesEmpty")}</p>
        ) : (
          <>
            <div className="reserve-row" style={{ alignItems: "center", marginBottom: 20 }}>
              <button className="btn secondary small" disabled={index >= groups.length - 1} onClick={() => setIndex(index + 1)}>
                ‹
              </button>
              <b style={{ textTransform: "capitalize" }}>{monthLabel}</b>
              <button className="btn secondary small" disabled={index <= 0} onClick={() => setIndex(index - 1)}>
                ›
              </button>
            </div>
            <div className="panel">
              <div className="reserve-row">
                <span>{t("account.economiesCount")}</span>
                <b className="figures">{current.count}</b>
              </div>
              <div className="reserve-row">
                <span>{t("account.economiesPaid")}</span>
                <span className="figures">{(current.paidCents / 100).toFixed(2)} €</span>
              </div>
              <div className="reserve-row reserve-total">
                <span>{t("account.economiesSaved")}</span>
                <b className="figures" style={{ color: "var(--sage)" }}>
                  {(current.savedCents / 100).toFixed(2)} €
                </b>
              </div>
            </div>
            <p className="page-sub" style={{ textAlign: "center", marginTop: 20 }}>
              {t("account.economiesTotal")} <b style={{ color: "var(--sage)" }}>{(totalSavedCents / 100).toFixed(2)} €</b>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
