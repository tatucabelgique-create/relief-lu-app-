import { useEffect, useRef, useState } from "react";
import { useI18n } from "../lib/i18n.jsx";
import { logout } from "../lib/auth";
import { useBackClose } from "../lib/useBackClose";
import { getMyProfile, updateMyProfile } from "../lib/customerProfile";
import { loadSavedPlaces, savePlace, SLOTS } from "../lib/savedPlaces";
import { searchPlaces } from "../lib/geolocation";
import CountryAutocomplete from "./CountryAutocomplete.jsx";

// Édition EN LIGNE d'un champ du profil — pas de modale/rectangle encadré
// (retour utilisateur 2026-12-26 sur une 1re version en modale : "UX pas
// beau, ça doit rester une ligne et pas un rectangle"). Taper sur la ligne
// la transforme sur place en champ actif (.inline-edit-input, juste un
// soulignement, voir index.css), au lieu d'ouvrir quoi que ce soit par-dessus.
// Enregistrement automatique : select/pays sauvegardent dès le choix
// (onChange/onChange autocomplete), texte/tél/date à la sortie du champ
// (onBlur) — pas de bouton "Enregistrer".
function PersonalInfoRow({ field, value, displayValue, onCommit }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(value || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  function startEditing() {
    setVal(value || "");
    setError("");
    setEditing(true);
  }

  async function commit(nextVal) {
    setEditing(false);
    if (nextVal === (value || "")) return; // rien n'a changé, pas d'appel réseau inutile
    setSaving(true);
    setError("");
    try {
      await onCommit(nextVal || null);
    } catch (err) {
      setError(err.message || t("account.recommendError"));
    }
    setSaving(false);
  }

  if (!editing) {
    return (
      <button className="profile-row" onClick={startEditing}>
        <span style={{ textAlign: "left" }}>
          <b style={{ display: "block" }}>{field.label}</b>
          <span className="page-sub" style={{ margin: 0 }}>
            {saving ? t("account.recommendSending") : displayValue}
          </span>
        </span>
        <span className="chevron">›</span>
      </button>
    );
  }

  return (
    <div className="profile-row" style={{ flexDirection: "column", alignItems: "stretch", gap: 4 }}>
      <b>{field.label}</b>
      {field.type === "select" ? (
        <select
          className="inline-edit-input"
          autoFocus
          value={val}
          onChange={(e) => {
            setVal(e.target.value);
            commit(e.target.value);
          }}
        >
          <option value="">{t("account.optional")}</option>
          {field.options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      ) : field.type === "country" ? (
        // Choix dans une liste fermée (recherche par saisie, même pattern
        // que CityAutocomplete.jsx) plutôt qu'un texte libre — évite les
        // graphies différentes d'un même pays. Sauvegarde dès la sélection.
        <CountryAutocomplete
          value={val}
          onChange={(country) => {
            setVal(country);
            commit(country);
          }}
          placeholder={t("account.fieldCountryPlaceholder")}
          inputClassName="inline-edit-input"
        />
      ) : (
        <input
          className="inline-edit-input"
          type={field.type}
          value={val}
          onChange={(e) => setVal(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          autoFocus
        />
      )}
      {error && <p className="error-msg">{error}</p>}
    </div>
  );
}

// Édition d'un lieu enregistré (Domicile/Travail/Autre) — recherche +
// résultats, garde une vraie modale (contrairement aux champs texte
// ci-dessus) : le choix d'un lieu a besoin d'une vraie liste de résultats à
// parcourir, pas juste une ligne à remplir. Même recherche Photon que
// LocationPicker.jsx/RecommendBusinessScreen.jsx (searchPlaces,
// lib/geolocation.js), stockage local uniquement (lib/savedPlaces.js).
function SlotEditModal({ slot, onClose, onSaved }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const debounceRef = useRef(null);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      return;
    }
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => setResults(await searchPlaces(query)), 300);
    return () => clearTimeout(debounceRef.current);
  }, [query]);

  function pick(place) {
    savePlace(slot, place);
    onSaved();
    onClose();
  }

  return (
    <div className="overlay overlay-above-sheet open" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <button className="close" onClick={onClose}>
          ✕
        </button>
        <h2>{t(`location.${slot}`)}</h2>
        <div className="location-search-field">
          <span className="location-search-icon">🔍</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("location.searchPlaceholder")} />
        </div>
        {query.trim() && (
          <div className="location-results" style={{ position: "static", marginTop: 6 }}>
            {results.map((r) => (
              <button key={r.label} className="location-row" onClick={() => pick(r)}>
                <span className="location-row-icon">📍</span>
                <span className="location-row-label">{r.label}</span>
              </button>
            ))}
            {!results.length && <div className="location-row location-row-muted">{t("location.noResults")}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

// "Détails du compte" (façon TGTG, capture fournie le 2026-12-26) — ouvert
// depuis la liste de l'accueil Profil (AccountView.jsx). "Informations
// personnelles" : nom/téléphone/pays/genre/préférences alimentaires/date de
// naissance, aucun n'existait avant (customer_profiles étendue en v50,
// cette table existait déjà pour le parrainage depuis v48). "Adresses de
// livraison" : Domicile/Travail/Autre, en réalité les mêmes lieux
// enregistrés que LocationPicker.jsx (lib/savedPlaces.js), pas une nouvelle
// fonctionnalité de livraison — relief.lu reste du retrait en magasin.
export default function AccountDetailsScreen({ user, onBack }) {
  const { t } = useI18n();
  const requestBack = useBackClose(onBack);
  const [profile, setProfile] = useState(null);
  const [places, setPlaces] = useState(() => loadSavedPlaces());
  const [editingSlot, setEditingSlot] = useState(null);

  useEffect(() => {
    getMyProfile(user.id)
      .then(setProfile)
      .catch(() => setProfile({}));
  }, [user.id]);

  const FIELDS = [
    { key: "full_name", label: t("account.fieldName"), type: "text", required: true },
    { key: "phone", label: t("account.fieldPhone"), type: "tel", required: true },
    { key: "country", label: t("account.fieldCountry"), type: "country", required: true },
    {
      key: "gender",
      label: t("account.fieldGender"),
      type: "select",
      options: [
        { value: "female", label: t("account.genderFemale") },
        { value: "male", label: t("account.genderMale") },
        { value: "other", label: t("account.genderOther") },
      ],
    },
    {
      key: "dietary_preferences",
      label: t("account.fieldDiet"),
      type: "select",
      options: [
        { value: "vegetarian", label: t("account.dietVegetarian") },
        { value: "vegan", label: t("account.dietVegan") },
        { value: "everything", label: t("account.dietEverything") },
        { value: "other", label: t("account.dietOther") },
      ],
    },
    { key: "birth_date", label: t("account.fieldBirthDate"), type: "date" },
  ];

  async function handleSaveField(key, value) {
    // N'écrit l'état local qu'une fois l'enregistrement confirmé — sinon un
    // échec réseau/base laisserait affiché un changement jamais vraiment
    // sauvegardé (PersonalInfoRow affiche l'erreur dans ce cas).
    await updateMyProfile(user.id, { [key]: value });
    setProfile((p) => ({ ...p, [key]: value }));
  }

  function displayValue(field) {
    const raw = profile?.[field.key];
    if (!raw) return field.required ? t("account.toFill") : t("account.optional");
    if (field.type === "select") {
      const opt = field.options.find((o) => o.value === raw);
      return opt ? opt.label : raw;
    }
    return raw;
  }

  if (profile === null) return null;

  return (
    <div className="merchant-profile">
      <div style={{ padding: "16px 20px 0" }}>
        <button className="icon-circle" onClick={requestBack} aria-label="back">
          ←
        </button>
        <h1 className="page-title" style={{ marginTop: 16 }}>
          {t("account.detailsTitle")}
        </h1>
      </div>
      <div className="bag-detail-body" style={{ paddingTop: 0 }}>
        <h2>{t("account.sectionPersonalInfo")}</h2>
        <div>
          <div className="profile-row" style={{ cursor: "default" }}>
            <span style={{ textAlign: "left" }}>
              <b style={{ display: "block" }}>{t("account.fieldEmailLabel")}</b>
              <span className="page-sub" style={{ margin: 0 }}>
                {user.email}
              </span>
            </span>
          </div>
          {FIELDS.map((field) => (
            <PersonalInfoRow
              key={field.key}
              field={field}
              value={profile?.[field.key]}
              displayValue={displayValue(field)}
              onCommit={(value) => handleSaveField(field.key, value)}
            />
          ))}
        </div>

        <h2 style={{ marginTop: 24 }}>{t("account.sectionAddresses")}</h2>
        <div>
          {SLOTS.map((slot) => (
            <button key={slot} className="profile-row" onClick={() => setEditingSlot(slot)}>
              <span style={{ textAlign: "left" }}>
                <b style={{ display: "block" }}>{t(`location.${slot}`)}</b>
                {places[slot] && (
                  <span className="page-sub" style={{ margin: 0 }}>
                    {places[slot].label}
                  </span>
                )}
              </span>
              <span className="chevron">›</span>
            </button>
          ))}
        </div>

        <button className="btn secondary" style={{ width: "100%", marginTop: 24 }} onClick={logout}>
          {t("account.logout")}
        </button>
      </div>

      {editingSlot && <SlotEditModal slot={editingSlot} onClose={() => setEditingSlot(null)} onSaved={() => setPlaces(loadSavedPlaces())} />}
    </div>
  );
}
