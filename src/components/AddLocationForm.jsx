import { useState } from "react";
import { useI18n } from "../lib/i18n.jsx";
import { createLocation } from "../lib/merchants";
import { geocodeAddress } from "../lib/geolocation";
import CityAutocomplete from "./CityAutocomplete.jsx";

// Ajoute un 2e (ou 3e...) point de vente à une entité déjà inscrite — champs
// volontairement réduits par rapport à MerchantRegistrationForm : pas de
// n° d'enregistrement / email / seuil de prix dynamique, qui sont des
// réglages d'entité déjà faits au premier enregistrement (voir
// db/db/schema-v45-merchant-locations.sql — business_name ici nomme CE
// point de vente, ex. "PAUL Belval", pas l'entité légale).
export default function AddLocationForm({ merchantId, onDone, onCancel }) {
  const { t } = useI18n();
  const [form, setForm] = useState({ business_name: "", address: "", postal_code: "", city: "", phone: "" });
  const [msg, setMsg] = useState(null);
  const [saving, setSaving] = useState(false);

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  async function handleSubmit() {
    setMsg(null);
    if (!form.business_name.trim() || !form.address.trim() || !form.postal_code.trim() || !form.city.trim() || !form.phone.trim()) {
      setMsg({ type: "error", text: t("merchant.reg.required") });
      return;
    }
    if (!/^L-\d{4}$/.test(form.postal_code.trim())) {
      setMsg({ type: "error", text: t("merchant.reg.postalCodeFormat") });
      return;
    }
    setSaving(true);
    try {
      const coords = await geocodeAddress(form.address, form.postal_code, form.city);
      const location = await createLocation(merchantId, { ...form, lat: coords?.lat, lng: coords?.lng });
      onDone(location);
    } catch (err) {
      setMsg({ type: "error", text: err.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel">
      <h2>{t("merchant.addLocation.title")}</h2>
      <p className="page-sub">{t("merchant.addLocation.desc")}</p>

      <div className="field">
        <label>{t("merchant.addLocation.name")}</label>
        <input value={form.business_name} onChange={(e) => set("business_name", e.target.value)} placeholder="PAUL Belval" />
      </div>
      <div className="field">
        <label>{t("merchant.reg.address")}</label>
        <input value={form.address} onChange={(e) => set("address", e.target.value)} placeholder="12 rue de la Gare" />
      </div>
      <div className="two-col">
        <div className="field">
          <label>{t("merchant.reg.postalCode")}</label>
          <input value={form.postal_code} onChange={(e) => set("postal_code", e.target.value)} placeholder={t("merchant.reg.postalCodePlaceholder")} />
        </div>
        <div className="field">
          <label>{t("merchant.reg.city")}</label>
          <CityAutocomplete value={form.city} onChange={(c) => set("city", c)} placeholder={t("merchant.reg.cityPlaceholder")} />
        </div>
      </div>
      <div className="field">
        <label>{t("merchant.reg.phone")}</label>
        <input type="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+352 621 234 567" />
      </div>

      <div style={{ display: "flex", gap: 10 }}>
        <button className="btn" onClick={handleSubmit} disabled={saving}>
          {t("merchant.addLocation.submit")}
        </button>
        <button className="btn secondary" type="button" onClick={onCancel} disabled={saving}>
          {t("cancel")}
        </button>
      </div>
      {msg && <p className="error-msg">{msg.text}</p>}
    </div>
  );
}
