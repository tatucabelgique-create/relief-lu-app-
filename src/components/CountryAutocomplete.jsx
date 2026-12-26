import { useEffect, useRef, useState } from "react";
import { COUNTRIES } from "../lib/countries";

// Même pattern que CityAutocomplete.jsx (liste fermée + recherche par
// saisie) — dupliqué plutôt que généralisé : les deux listes n'ont rien en
// commun (pays vs villes luxembourgeoises) et resteraient de toute façon
// deux composants quasi identiques mais appelés différemment ; le vrai
// partage utile serait la logique normalize()/filtrage, pas la liste.
// Enlève les accents pour une recherche tolérante (même objectif que
// normalize() dans CityAutocomplete.jsx, mais écrit sans littéral regex
// d'intervalle Unicode — ce fichier a montré que ce caractère d'intervalle
// se corrompt facilement au moment de l'écriture/l'édition du fichier).
function normalize(s) {
  return Array.from(s.normalize("NFD"))
    .filter((ch) => {
      const code = ch.codePointAt(0);
      return code < 0x0300 || code > 0x036f; // plage des diacritiques combinants
    })
    .join("")
    .toLowerCase();
}

export default function CountryAutocomplete({ value, onChange, placeholder, id, inputClassName }) {
  const [query, setQuery] = useState(value || "");
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    setQuery(value || "");
  }, [value]);

  useEffect(() => {
    function onClickOutside(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
        if (query !== value) {
          setQuery(value || "");
        }
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [query, value]);

  const matches = query.trim() === "" ? [] : COUNTRIES.filter((c) => normalize(c).includes(normalize(query.trim()))).slice(0, 8);

  function selectCountry(country) {
    setQuery(country);
    onChange(country);
    setOpen(false);
  }

  return (
    <div ref={wrapRef} style={{ position: "relative" }}>
      <input
        id={id}
        className={inputClassName}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder={placeholder}
        autoComplete="off"
      />
      {open && matches.length > 0 && (
        <div
          className="location-results"
          style={{ position: "absolute", zIndex: 5, width: "100%", background: "var(--navy-2)", borderRadius: 10, marginTop: 4, boxShadow: "0 8px 20px rgba(0,0,0,0.35)" }}
        >
          {matches.map((c) => (
            <button key={c} type="button" className="location-row" onClick={() => selectCountry(c)}>
              <span className="location-row-label">{c}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
