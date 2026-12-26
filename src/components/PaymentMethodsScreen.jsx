import { useEffect, useState } from "react";
import { useI18n } from "../lib/i18n.jsx";
import { useBackClose } from "../lib/useBackClose";
import { listPaymentMethods, createCardSetupSession, deletePaymentMethod } from "../lib/paymentMethods";

// Écran "Cartes de paiement" (Gestion de compte) — liste les cartes
// enregistrées sur le Stripe Customer du client (schema-v52), permet d'en
// ajouter une (redirection vers une session Stripe Checkout en mode "setup",
// retour sur ?card_setup=1|0 — voir App.jsx) et d'en supprimer. Même carte
// que celle proposée automatiquement par Stripe Checkout au prochain achat
// (create-checkout-session attache désormais chaque paiement à ce même
// Customer).
export default function PaymentMethodsScreen({ onBack }) {
  const { t } = useI18n();
  const requestBack = useBackClose(onBack);
  const [cards, setCards] = useState(null);
  const [error, setError] = useState(null);
  const [adding, setAdding] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  async function refresh() {
    try {
      setCards(await listPaymentMethods());
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function handleAdd() {
    setAdding(true);
    setError(null);
    try {
      window.location.href = await createCardSetupSession();
    } catch (err) {
      setError(err.message);
      setAdding(false);
    }
  }

  async function handleDelete(card) {
    if (!window.confirm(t("account.paymentCardDeleteConfirm"))) return;
    setDeletingId(card.id);
    setError(null);
    try {
      await deletePaymentMethod(card.id);
      setCards((prev) => prev.filter((c) => c.id !== card.id));
    } catch (err) {
      setError(err.message);
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="merchant-profile">
      <div className="merchant-profile-header">
        <button className="icon-circle" onClick={requestBack} aria-label="back">
          ←
        </button>
        <b>{t("account.settingsPaymentCards")}</b>
        <span style={{ width: 38 }} />
      </div>
      <div className="bag-detail-body" style={{ paddingTop: 74 }}>
        {error && <p className="error-msg">{error}</p>}

        {cards === null ? (
          <p className="page-sub">{t("public.loading")}</p>
        ) : cards.length === 0 ? (
          <p className="page-sub">{t("account.paymentCardsEmpty")}</p>
        ) : (
          <div>
            {cards.map((card) => (
              <div className="profile-row" key={card.id}>
                <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                  <span aria-hidden="true">💳</span>
                  <span>
                    {card.brand.toUpperCase()} •••• {card.last4}
                    <span className="page-sub" style={{ margin: "2px 0 0" }}>
                      {t("account.paymentCardExpires")} {String(card.exp_month).padStart(2, "0")}/{card.exp_year}
                    </span>
                  </span>
                </span>
                <button
                  className="btn secondary small"
                  disabled={deletingId === card.id}
                  onClick={() => handleDelete(card)}
                >
                  {t("account.paymentCardRemove")}
                </button>
              </div>
            ))}
          </div>
        )}

        <button className="btn" style={{ width: "100%", marginTop: 24 }} disabled={adding} onClick={handleAdd}>
          {adding ? "…" : t("account.paymentCardAdd")}
        </button>
      </div>
    </div>
  );
}
