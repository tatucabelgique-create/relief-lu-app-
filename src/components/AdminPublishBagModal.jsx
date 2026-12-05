import { useEffect, useState } from "react";
import { publishBag, uploadBagPhoto, loadMerchantBags, cancelBag } from "../lib/bags";
import { loadBagTemplates } from "../lib/bagTemplates";
import { getRecentSoldCount } from "../lib/merchantStats";
import { notifyNewBag } from "../lib/notify";
import { getErrorMessage } from "../lib/auth";

const emptyForm = {
  title: "",
  category: "boulangerie",
  desc: "",
  originalPrice: "",
  price: 4,
  qty: 5,
  start: "",
  end: "",
  recurring: false,
  containerProvided: false,
  bagProvided: false,
  vegetarian: false,
  vegan: false,
  snack: false,
  dlcConfirmed: false,
};

// Mêmes champs, mêmes règles et le même calcul de prix suggéré que le
// formulaire de MerchantDashboard.jsx — dupliqué plutôt que partagé pour ne
// pas toucher au flux commerçant qui tourne déjà en prod, voir le commentaire
// de schema-v40 pour le reste (policy d'insertion dédiée à l'admin).
export default function AdminPublishBagModal({ merchant, onClose, onPublished }) {
  const [form, setForm] = useState(emptyForm);
  const [priceTouched, setPriceTouched] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [msg, setMsg] = useState(null);
  const [templates, setTemplates] = useState([]);
  const [recentSoldCount, setRecentSoldCount] = useState(0);
  // Gère les paniers déjà publiés pour ce commerçant (annulation) — sans ça,
  // l'admin pouvait publier mais n'avait aucune surface pour revenir dessus
  // ensuite, faute d'accès au compte du commerçant lui-même.
  const [merchantBags, setMerchantBags] = useState([]);
  const [cancellingId, setCancellingId] = useState(null);

  // merchant.locationId n'existe que si "merchant" vient de listMerchants()
  // (voir merchants.js, v45) ; sinon merchant.id EST déjà l'id du point de
  // vente principal — même repli qu'ailleurs dans l'app (PublicView.jsx).
  const locationId = merchant.locationId ?? merchant.id;

  async function refreshBags() {
    setMerchantBags(await loadMerchantBags(locationId));
  }

  async function handleCancel(bagId) {
    if (!window.confirm("Annuler ce panier ?")) return;
    setCancellingId(bagId);
    try {
      await cancelBag(bagId);
      await refreshBags();
    } finally {
      setCancellingId(null);
    }
  }
  // Même pattern que LegalModal.jsx (voir .overlay.closing dans index.css).
  const [closing, setClosing] = useState(false);
  function requestClose() {
    if (closing) return;
    setClosing(true);
    setTimeout(onClose, 220);
  }

  useEffect(() => {
    loadBagTemplates(merchant.id)
      .then(setTemplates)
      .catch(() => {});
    if (merchant?.dynamic_pricing_threshold != null) {
      getRecentSoldCount(merchant.id)
        .then(setRecentSoldCount)
        .catch(() => {});
    }
    refreshBags();
  }, [merchant.id]);

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  function setOriginalPrice(value) {
    const threshold = merchant?.dynamic_pricing_threshold;
    const divisor = threshold != null && recentSoldCount >= threshold ? 2 : 3;
    setForm((f) => ({
      ...f,
      originalPrice: value,
      price: priceTouched ? f.price : value ? suggestPrice(parseFloat(value), divisor) : f.price,
    }));
  }

  function suggestPrice(original, divisor) {
    const rawCents = (original * 100) / divisor;
    const wholeEuros = Math.floor(rawCents / 100);
    const candidates = [];
    for (let e = wholeEuros - 1; e <= wholeEuros + 1; e++) {
      for (const ending of [49, 95, 99]) candidates.push(e * 100 + ending);
    }
    let cents = candidates.reduce((best, c) => (Math.abs(c - rawCents) < Math.abs(best - rawCents) ? c : best));
    cents = Math.max(399, cents);
    return (cents / 100).toFixed(2);
  }

  function setPrice(value) {
    setPriceTouched(true);
    set("price", value);
  }

  function setVegan(checked) {
    setForm((f) => ({ ...f, vegan: checked, vegetarian: checked ? true : f.vegetarian }));
  }

  function setCategory(value) {
    setForm((f) => ({ ...f, category: value, snack: value === "snack" }));
  }

  function todayAt(timeHHmm) {
    const [h, m] = timeHHmm.split(":").map(Number);
    const d = new Date();
    d.setHours(h, m, 0, 0);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function timeOf(datetimeLocal) {
    return datetimeLocal.split("T")[1] || "";
  }

  function applyTemplate(tpl) {
    setForm((f) => ({
      ...f,
      title: tpl.title,
      category: tpl.category,
      desc: tpl.description,
      price: (tpl.price_cents / 100).toFixed(2),
      originalPrice: tpl.original_price_cents ? (tpl.original_price_cents / 100).toFixed(2) : "",
      qty: "",
      start: todayAt(tpl.pickup_start_time),
      end: todayAt(tpl.pickup_end_time),
      containerProvided: tpl.container_provided,
      bagProvided: tpl.bag_provided,
      vegetarian: tpl.vegetarian,
      vegan: tpl.vegan,
      snack: tpl.snack,
      dlcConfirmed: false,
    }));
    setPriceTouched(true);
    setMsg(null);
  }

  async function handlePublish() {
    setMsg(null);
    if (!form.title || !form.start || !form.end) {
      setMsg({ type: "error", text: "Titre et créneau de retrait sont obligatoires." });
      return;
    }
    if (new Date(form.end) <= new Date(form.start)) {
      setMsg({ type: "error", text: "Le retrait « jusqu'à » doit être après le retrait « à partir de »." });
      return;
    }
    if (new Date(form.end) <= new Date()) {
      setMsg({ type: "error", text: "L'horaire de retrait est déjà passé — ajustez-le avant de publier." });
      return;
    }
    if (!form.dlcConfirmed) {
      setMsg({ type: "error", text: "Confirme qu'aucun produit n'a dépassé sa DLC avant de publier." });
      return;
    }
    if (parseFloat(form.price || "0") < 3.99) {
      setMsg({ type: "error", text: "Le prix réduit doit être d'au moins 3,99€." });
      return;
    }

    let image_url = null;
    let photoFailed = false;
    if (photo) {
      try {
        image_url = await uploadBagPhoto(merchant.id, photo);
      } catch {
        photoFailed = true;
      }
    }

    try {
      const newBag = await publishBag({
        merchant_id: merchant.id,
        location_id: locationId,
        title: form.title.trim(),
        category: form.category,
        description: form.desc.trim(),
        price_cents: Math.round(parseFloat(form.price || "0") * 100),
        original_price_cents: form.originalPrice ? Math.round(parseFloat(form.originalPrice) * 100) : null,
        quantity_total: parseInt(form.qty || "1", 10),
        quantity_left: parseInt(form.qty || "1", 10),
        pickup_start: new Date(form.start).toISOString(),
        pickup_end: new Date(form.end).toISOString(),
        is_recurring: form.recurring,
        container_provided: form.containerProvided,
        bag_provided: form.bagProvided,
        vegetarian: form.vegetarian,
        vegan: form.vegan,
        snack: form.snack,
        image_url,
      });
      notifyNewBag(newBag);
      setMsg(
        photoFailed
          ? { type: "success", text: "Sachet publié ! (la photo n'a pas pu être envoyée)" }
          : { type: "success", text: "Sachet publié pour ce commerçant !" }
      );
      setForm(emptyForm);
      setPriceTouched(false);
      setPhoto(null);
      await refreshBags();
      onPublished?.();
    } catch (err) {
      setMsg({ type: "error", text: getErrorMessage(err) });
    }
  }

  return (
    <div className={`overlay ${closing ? "closing" : "open"}`} onClick={(e) => e.target === e.currentTarget && requestClose()}>
      <div className="modal" style={{ maxWidth: 520, maxHeight: "86vh", overflowY: "auto" }}>
        <button className="close" onClick={requestClose}>
          ✕
        </button>
        <h2>Publier un panier — {merchant.business_name}</h2>
        <p className="page-sub" style={{ marginBottom: 16 }}>
          Publié directement au nom de ce commerçant (sans avoir besoin de son compte).
        </p>

        {templates.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <p className="field-hint" style={{ marginBottom: 8 }}>
              Modèles enregistrés par ce commerçant — clique pour pré-remplir, il ne restera que la quantité à indiquer :
            </p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {templates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  className="pill-base chip-pill-outline"
                  onClick={() => applyTemplate(tpl)}
                  style={{ cursor: "pointer" }}
                >
                  {tpl.title}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="two-col">
          <div className="field">
            <label>Titre</label>
            <input value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Panier boulangerie du soir" />
          </div>
          <div className="field">
            <label>Catégorie</label>
            <select value={form.category} onChange={(e) => setCategory(e.target.value)}>
              <option value="plats_prepares">Plats préparés</option>
              <option value="boulangerie">Boulangerie</option>
              <option value="sushi">Poké bowls & sushis</option>
              <option value="epicerie">Épicerie</option>
              <option value="snack">Snack sucré/salé</option>
              <option value="sandwichs">Sandwichs & salades</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label>Description</label>
          <textarea value={form.desc} onChange={(e) => set("desc", e.target.value)} placeholder="Ce que contient le sachet, en général" />
        </div>
        <div className="two-col">
          <div className="field">
            <label>Valeur normale (€)</label>
            <input type="number" min="0" step="0.5" value={form.originalPrice} onChange={(e) => setOriginalPrice(e.target.value)} placeholder="optionnel" />
          </div>
          <div className="field">
            <label>Prix réduit (€)</label>
            <input type="number" min="3.99" step="0.5" value={form.price} onChange={(e) => setPrice(e.target.value)} />
          </div>
        </div>
        <div className="two-col">
          <div className="field">
            <label>Quantité disponible</label>
            <input type="number" min="1" step="1" value={form.qty} onChange={(e) => set("qty", e.target.value)} />
          </div>
        </div>
        <div className="two-col">
          <div className="field">
            <label>Retrait à partir de</label>
            <input type="datetime-local" value={form.start} onChange={(e) => set("start", e.target.value)} />
          </div>
          <div className="field">
            <label>Retrait jusqu'à</label>
            <input type="datetime-local" value={form.end} onChange={(e) => set("end", e.target.value)} />
          </div>
        </div>

        <label className="checkbox-field">
          <input type="checkbox" checked={form.recurring} onChange={(e) => set("recurring", e.target.checked)} />
          <span>Répéter chaque jour</span>
        </label>
        <label className="checkbox-field">
          <input type="checkbox" checked={form.containerProvided} onChange={(e) => set("containerProvided", e.target.checked)} />
          <span>Le contenant est fourni</span>
        </label>
        <label className="checkbox-field">
          <input type="checkbox" checked={form.bagProvided} onChange={(e) => set("bagProvided", e.target.checked)} />
          <span>Le sac de transport est fourni</span>
        </label>
        <label className="checkbox-field">
          <input type="checkbox" checked={form.vegetarian} onChange={(e) => set("vegetarian", e.target.checked)} />
          <span>Végétarien</span>
        </label>
        <label className="checkbox-field">
          <input type="checkbox" checked={form.vegan} onChange={(e) => setVegan(e.target.checked)} />
          <span>Végan</span>
        </label>

        <div className="field">
          <label>Photo (optionnel)</label>
          <input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files[0] || null)} />
        </div>

        <label className="checkbox-field">
          <input type="checkbox" checked={form.dlcConfirmed} onChange={(e) => set("dlcConfirmed", e.target.checked)} />
          <span>Je certifie qu'aucun produit de ce sachet n'a dépassé sa Date Limite de Consommation (DLC)</span>
        </label>

        <button className="btn" style={{ marginTop: 10 }} onClick={handlePublish}>
          Publier
        </button>
        {msg && <p className={msg.type === "error" ? "error-msg" : "success-msg"}>{msg.text}</p>}

        <div className="divider" style={{ margin: "20px 0" }} />
        <h3 style={{ marginBottom: 10 }}>Paniers de ce commerçant</h3>
        {!merchantBags.length ? (
          <p className="page-sub">Aucun panier pour l'instant.</p>
        ) : (
          merchantBags.map((b) => (
            <div className="my-bag" key={b.id}>
              <div className="info">
                <b>{b.title}</b>
                <span>
                  {b.quantity_left}/{b.quantity_total} restants — {b.status}
                </span>
              </div>
              {b.status !== "cancelled" && (
                <button
                  className="btn secondary small"
                  onClick={() => handleCancel(b.id)}
                  disabled={cancellingId === b.id}
                >
                  {cancellingId === b.id ? "…" : "Annuler"}
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
