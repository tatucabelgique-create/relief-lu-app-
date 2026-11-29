import { useEffect, useRef, useState } from "react";
import { LUXEMBOURG_CITIES } from "../lib/cities";

// Enlève les accents pour une recherche tolérante — un commerçant qui tape
// "petange" (sans é, clavier/habitude) doit quand même trouver "Pétange".
function normalize(s) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

// Remplace le <select> à 532 options (voir src/lib/cities.js) par un champ
// texte avec suggestions filtrées au fur et à mesure de la frappe — faire
// défiler une liste déroulante de cette taille n'est pas utilisable. Reste
// malgré tout une liste FERMÉE (le commerçant doit choisir une suggestion
// exacte, pas taper n'importe quoi) : le filtrage par ville ailleurs dans
// l'app (footer, notifications) dépend d'un nom de ville identique au
// caractère près, voir le commentaire dans cities.js.
export default function CityAutocomplete({ value, onChange, placeholder, id }) {
  const [query, setQuery] = useState(value || "");
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);

  // Si le parent change `value` de l'extérieur (ex. remise à zéro du
  // formulaire), le champ doit suivre plutôt que garder une frappe périmée.
  useEffect(() => {
    setQuery(value || "");
  }, [value]);

  useEffect(() => {
    function onClickOutside(e) {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) {
        setOpen(false);
        // Un texte qui ne correspond à aucune ville exacte ne doit jamais
        // rester affiché comme si c'était une sélection valide — sans ça,
        // le formulaire pourrait soumettre une chaîne jamais choisie dans
        // la liste, invisible pour le filtrage par ville du reste de l'app.
        if (query !== value) {
          setQuery(value || "");
        }
      }
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [query, value]);

  const matches =
    query.trim() === ""
      ? []
      : LUXEMBOURG_CITIES.filter((c) => normalize(c).includes(normalize(query.trim()))).slice(0, 8);

  function selectCity(city) {
    setQuery(city);
    onChange(city);
    setOpen(false);
  }

  return (
    <div ref={wrapRef} style={{ position: "relative" }}>
      <input
        id={id}
        value={query}
        onChange={(e) => {
          // Ne touche QUE l'état local tant que rien n'est confirmé — si ça
          // répercutait aussi onChange("") sur le parent à chaque frappe,
          // ça entrait en conflit avec l'effet de synchronisation ci-dessus
          // (qui aurait alors effacé ce qu'on est en train de taper). La
          // valeur du parent n'est invalidée qu'au clic en dehors, voir
          // onClickOutside — jamais pendant la frappe elle-même.
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder={placeholder}
        autoComplete="off"
      />
      {open && matches.length > 0 && (
        <div className="location-results" style={{ position: "absolute", zIndex: 5, width: "100%", background: "var(--navy-2)", borderRadius: 10, marginTop: 4, boxShadow: "0 8px 20px rgba(0,0,0,0.35)" }}>
          {matches.map((c) => (
            <button key={c} type="button" className="location-row" onClick={() => selectCity(c)}>
              <span className="location-row-label">{c}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
