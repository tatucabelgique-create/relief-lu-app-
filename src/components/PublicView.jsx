import { useEffect, useMemo, useRef, useState, lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "../lib/i18n.jsx";
import { supabase } from "../lib/supabase";
import { loadActiveBags, loadSoldOutToday, loadMerchantsWithoutActiveBag } from "../lib/bags";
import { getMerchantOrNull } from "../lib/merchants";
import { haversineKm, loadSavedPosition, locate, savePosition, reverseGeocode, searchPlaces } from "../lib/geolocation";
import { useFavorites } from "../lib/favorites";
import { getMerchantRatings } from "../lib/reviews";
import BagCard, { isToday, isTomorrow } from "./BagCard.jsx";
import BagCardSkeleton from "./BagCardSkeleton.jsx";
import MerchantPlaceholderCard from "./MerchantPlaceholderCard.jsx";
// Chargé à la demande — embarque Leaflet et la génération de QR code,
// inutiles tant qu'aucune fiche sachet n'est ouverte (voir l'audit
// performance Clarity du 2026-11-29 : gros bundle initial, INP pénalisé).
const BagDetail = lazy(() => import("./BagDetail.jsx"));
// Chargés à la demande eux aussi (voir audit Lighthouse, 2026-12-02) :
// MerchantProfile et MapView importent tous deux Leaflet (CSS + JS +
// icônes, voir lib/leafletIcon.js) — Leaflet se chargeait avant pour toute
// l'app dès l'ouverture, y compris l'écran d'accueil qui n'affiche jamais
// de carte. Confirmé par Lighthouse comme cause majeure du LCP (12s de
// travail processeur avant même que la 1ère image ne puisse s'afficher).
const MerchantProfile = lazy(() => import("./MerchantProfile.jsx"));
const MapView = lazy(() => import("./MapView.jsx"));
import ReserveModal from "./ReserveModal.jsx";
import CategoryIconRow from "./CategoryIconRow.jsx";
import LocationPicker from "./LocationPicker.jsx";
import CategoryPicker from "./CategoryPicker.jsx";
import ImpactBanner from "./ImpactBanner.jsx";
import MissionIntro from "./MissionIntro.jsx";

export default function PublicView({ user, pendingReserveBagId, onPendingReserveHandled, onOpenLegal, compact = false }) {
  const { t } = useI18n();
  const [bags, setBags] = useState(null); // null = loading
  const [reserving, setReserving] = useState(null);
  // Quantité + choix carte/espèces déjà faits sur BagDetail.jsx — null quand
  // on réserve directement depuis la liste (BagCard), auquel cas
  // ReserveModal affiche encore son propre écran de sélection.
  const [reserveOptions, setReserveOptions] = useState(null);
  const [viewingDetail, setViewingDetail] = useState(null);
  const [viewingMerchant, setViewingMerchant] = useState(null);
  // Tableau, pas une simple string : Parcourir permet de cocher plusieurs
  // catégories à la fois (OU logique, comme chez TGTG) via CategoryPicker.
  // Découvrir (CategoryIconRow, FiltersBar) reste volontairement en
  // sélection unique — chacun garde sa propre UX, les deux lisent/écrivent
  // ce même tableau via les adaptateurs `category`/`setCategory` ci-dessous.
  const [categories, setCategories] = useState([]);
  const category = categories[0] || "";
  const setCategory = (value) => setCategories(value ? [value] : []);
  const [sort, setSort] = useState("recent");
  // Préremplie depuis ?city=... (liens "Villes" du footer de la landing) —
  // réutilise la recherche texte existante plutôt qu'un filtre à part,
  // puisqu'elle matche déjà le nom du commerçant en plus du titre (voir
  // plus bas, étendu pour matcher aussi la ville du commerçant).
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get("city") || "");
  // Recherche ville/adresse du hero d'accueil (capture TGTG fournie) —
  // état distinct de `search` ci-dessus : celui-ci filtre les sachets par
  // mots-clés, alors que le hero doit resélectionner une position (même
  // résultat que "Utiliser ma position"), pas filtrer la liste affichée.
  const [heroPlaceQuery, setHeroPlaceQuery] = useState("");
  const [heroPlaceResults, setHeroPlaceResults] = useState([]);
  const [heroPlaceSearching, setHeroPlaceSearching] = useState(false);
  const heroPlaceDebounceRef = useRef(null);
  const [diet, setDiet] = useState("");
  const [pickupTime, setPickupTime] = useState("");
  // Puce "Snacks sucrés & salés" de CategoryIconRow — pas de filtre
  // existant à réutiliser comme pour diet/pickupTime, donc état dédié.
  const [snackOnly, setSnackOnly] = useState(false);
  const [userPos, setUserPos] = useState(() => loadSavedPosition());
  // Nom lisible du lieu courant ("Cap d'Agde, Agde" façon TGTG), affiché à
  // côté du bouton position — distinct de userPos (coordonnées), car la
  // géolocalisation GPS ne renvoie qu'un lat/lng, pas de nom.
  const [userPosLabel, setUserPosLabel] = useState(() => loadSavedPosition()?.label || null);
  const [geoStatus, setGeoStatus] = useState("idle");
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);
  const { favoriteIds, toggleFavorite } = useFavorites(user);
  const [ratings, setRatings] = useState({});
  const [soldOutToday, setSoldOutToday] = useState([]);
  const [newMerchants, setNewMerchants] = useState([]);

  async function refresh() {
    // Les 3 requêtes sont indépendantes — les lancer en parallèle plutôt
    // qu'en séquence évite surtout qu'un 2e/3e lot de cartes arrive après
    // coup dans #discover-results et redécale la page une seconde fois
    // (voir l'audit CLS du 2026-12-07 : le squelette de chargement ne
    // couvrait que la 1ère vague, "bags", pas "newMerchants" arrivant
    // ensuite). En les groupant, le squelette ne disparaît qu'une fois
    // tout le contenu final connu, en un seul rendu.
    const [activeBags, soldOut, merchantsWithoutBag] = await Promise.all([
      loadActiveBags(),
      loadSoldOutToday(),
      loadMerchantsWithoutActiveBag(),
    ]);
    setBags(activeBags);
    setSoldOutToday(soldOut);
    setNewMerchants(merchantsWithoutBag);
  }

  useEffect(() => {
    refresh();
    getMerchantRatings().then(setRatings);

    // Demande la position automatiquement à l'ouverture plutôt que d'attendre
    // un tap sur "Utiliser ma position" — si elle a déjà été refusée, le
    // navigateur ne réaffiche pas de popup (comportement natif), donc pas de
    // risque de solliciter l'utilisateur en boucle. Si elle avait déjà été
    // accordée, ce useEffect ne fait rien puisque userPos est déjà rempli
    // depuis le localStorage (voir useState plus haut).
    if (!userPos) handleLocate();

    // Recharge la liste à chaque retour au premier plan — sans ça, un sachet
    // publié pendant que l'app était en arrière-plan (ou ouverte depuis une
    // notification) restait invisible tant qu'on ne fermait/rouvrait pas
    // complètement l'app.
    function onVisible() {
      if (document.visibilityState === "visible") refresh();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  // Pousse les changements de sachets (prix modifié, stock qui baisse, panier
  // annulé/épuisé) aux visiteurs qui ont déjà la page ouverte, sans attendre
  // un rechargement — voir schema-v26-realtime-bags.sql pour la publication
  // Postgres correspondante. Un INSERT déclenche un refresh() complet plutôt
  // qu'une fusion manuelle : le payload réaltime ne contient que les colonnes
  // de "bags", pas la jointure merchants(...) dont BagCard a besoin pour
  // afficher le nom/l'adresse du commerçant.
  useEffect(() => {
    function isStillActive(row) {
      return row.status === "active" && row.quantity_left > 0 && new Date(row.pickup_end) > new Date();
    }

    const channel = supabase
      .channel("public-bags-changes")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "bags" }, () => refresh())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "bags" }, (payload) => {
        setBags((current) => {
          if (!current) return current;
          const exists = current.some((b) => b.id === payload.new.id);
          if (!exists) return current;
          if (!isStillActive(payload.new)) {
            return current.filter((b) => b.id !== payload.new.id);
          }
          return current.map((b) => (b.id === payload.new.id ? { ...b, ...payload.new } : b));
        });
        // viewingDetail garde sa propre référence (voir plus bas où elle est
        // fixée depuis un clic) — sans ce merge, quelqu'un en train de lire
        // le détail d'un panier verrait un prix figé même après ce qui
        // précède a mis à jour la liste.
        setViewingDetail((current) => (current?.id === payload.new.id ? { ...current, ...payload.new } : current));
      })
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "bags" }, (payload) => {
        setBags((current) => (current ? current.filter((b) => b.id !== payload.old.id) : current));
      })
      .subscribe();

    return () => supabase.removeChannel(channel);
  }, []);

  // Ouvre directement la fiche commerçant depuis ?merchant=<id> — utilisé
  // par les pages statiques /commercant/<slug>/ générées au build (voir
  // scripts/generate-merchant-pages.mjs) pour renvoyer vers l'app réelle.
  useEffect(() => {
    const merchantId = new URLSearchParams(window.location.search).get("merchant");
    if (!merchantId) return;
    getMerchantOrNull(merchantId)
      .then((m) => m && setViewingMerchant(m))
      .catch(() => {});
  }, []);

  // Retire ?city=... de l'URL juste après l'avoir lu dans `search` (voir son
  // useState plus haut) — sans ça, le paramètre reste figé dans la barre
  // d'adresse indéfiniment (pas de routeur côté client), et comme Découvrir
  // et Parcourir sont deux rendus mutuellement exclusifs dans App.jsx (donc
  // deux montages distincts de PublicView, pas une seule instance qui
  // persiste), CHAQUE bascule d'onglet relisait ce même ?city= et réécrasait
  // la recherche, y compris un texte tapé entre-temps dans Parcourir (bug
  // remonté le 2026-12-07 : "la ville reste figée, Parcourir n'affiche plus
  // rien"). Une fois consommé ici, les montages suivants repartent neutres.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has("city")) return;
    params.delete("city");
    const rest = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : "") + window.location.hash);
  }, []);

  // Rouvre la modale de réservation sur le sachet précis après un retour de
  // lien magique déclenché depuis "Réserver" (voir ReserveModal + App.jsx).
  useEffect(() => {
    if (!pendingReserveBagId || !bags) return;
    const bag = bags.find((b) => b.id === pendingReserveBagId);
    if (bag) setReserving(bag);
    onPendingReserveHandled?.();
  }, [pendingReserveBagId, bags]);

  // Choix depuis LocationPicker (recherche libre ou emplacement enregistré,
  // Domicile/Travail/Autre) — même état que la géolocalisation GPS
  // (userPos), pour que tri par distance et carte réagissent pareil. Le
  // label vient déjà de Photon (searchPlaces) ou d'un lieu enregistré, pas
  // besoin de géocodage inverse ici contrairement à handleLocate.
  function handleSelectPlace(pos, label) {
    setUserPos(pos);
    setUserPosLabel(label || null);
    savePosition({ ...pos, label: label || null });
    setGeoStatus("ok");
    // Trie par proximité plutôt que de masquer quoi que ce soit — la ville
    // sert uniquement à réordonner la grille déjà complète, pas à en
    // retirer des résultats.
    setSort("distance");
    document.getElementById("discover-results")?.scrollIntoView({ behavior: "smooth" });
  }

  // Recherche ville/adresse du hero — même pattern de debounce que
  // LocationPicker.jsx, mais à partir de 3 caractères seulement (champ
  // principal de la page d'accueil, pas une feuille de recherche dédiée).
  useEffect(() => {
    if (heroPlaceQuery.trim().length < 3) {
      setHeroPlaceResults([]);
      setHeroPlaceSearching(false);
      return;
    }
    setHeroPlaceSearching(true);
    clearTimeout(heroPlaceDebounceRef.current);
    heroPlaceDebounceRef.current = setTimeout(async () => {
      setHeroPlaceResults(await searchPlaces(heroPlaceQuery));
      setHeroPlaceSearching(false);
    }, 300);
    return () => clearTimeout(heroPlaceDebounceRef.current);
  }, [heroPlaceQuery]);

  function handleHeroPlaceSelect(place) {
    handleSelectPlace({ lat: place.lat, lng: place.lng }, place.label);
    setHeroPlaceQuery("");
    setHeroPlaceResults([]);
  }

  async function handleLocate() {
    setGeoStatus("loading");
    try {
      const pos = await locate();
      setUserPos(pos);
      setGeoStatus("ok");
      // Le GPS ne renvoie qu'un lat/lng — géocodage inverse pour afficher un
      // nom lisible ("Cap d'Agde, Agde") à côté du bouton, façon TGTG.
      // Résolu après coup, sans bloquer l'affichage de la position elle-même.
      const label = await reverseGeocode(pos.lat, pos.lng);
      setUserPosLabel(label);
      savePosition({ ...pos, label });
    } catch {
      setGeoStatus("denied");
    }
  }

  const filtered = useMemo(() => {
    if (!bags) return [];
    let list = bags.map((b) => ({
      ...b,
      distanceKm: userPos && b.merchants?.lat != null ? haversineKm(userPos.lat, userPos.lng, b.merchants.lat, b.merchants.lng) : null,
    }));

    if (categories.length) list = list.filter((b) => categories.includes(b.category));
    if (diet === "vegetarian") list = list.filter((b) => b.vegetarian);
    else if (diet === "vegan") list = list.filter((b) => b.vegan);
    if (pickupTime === "today") list = list.filter((b) => isToday(b.pickup_start));
    else if (pickupTime === "tomorrow") list = list.filter((b) => isTomorrow(b.pickup_start));
    if (snackOnly) list = list.filter((b) => b.snack);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((b) => {
        const city = b.merchants?.city?.toLowerCase();
        return (
          b.title.toLowerCase().includes(q) ||
          b.merchants?.business_name?.toLowerCase().includes(q) ||
          // Bidirectionnel côté ville : les commerçants inscrits avant le
          // passage en liste fermée (voir lib/cities.js) ont parfois une
          // variante plus courte ("Luxembourg" au lieu de
          // "Luxembourg-Ville") — sans ça, un clic sur le footer ne les
          // retrouve jamais alors qu'ils sont clairement dans cette ville.
          (city && (city.includes(q) || q.includes(city)))
        );
      });
    }

    if (sort === "price") list = [...list].sort((a, b) => a.price_cents - b.price_cents);
    else if (sort === "distance")
      list = [...list].sort((a, b) => {
        if (a.distanceKm == null) return 1;
        if (b.distanceKm == null) return -1;
        return a.distanceKm - b.distanceKm;
      });
    else list = [...list].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    return list;
  }, [bags, categories, diet, pickupTime, snackOnly, search, sort, userPos]);

  // Sous-ensemble trié par urgence de retrait — reprend le pattern "À sauver
  // avant qu'il ne soit trop tard" façon TGTG. Affiché seulement s'il reste
  // des sachets EN PLUS dans la grille du dessous — sinon le carrousel et la
  // grille montrent exactement les mêmes cartes en double, ce qui ressemble
  // à un bug plutôt qu'à une mise en avant utile.
  const closingSoon = useMemo(() => {
    return [...filtered].sort((a, b) => new Date(a.pickup_end) - new Date(b.pickup_end)).slice(0, 8);
  }, [filtered]);
  const showCarousel = !search.trim() && !categories.length && closingSoon.length > 1 && filtered.length > closingSoon.length;

  const soldOutTodayWithDistance = useMemo(() => {
    return soldOutToday.map((b) => ({
      ...b,
      distanceKm: userPos && b.merchants?.lat != null ? haversineKm(userPos.lat, userPos.lng, b.merchants.lat, b.merchants.lng) : null,
    }));
  }, [soldOutToday, userPos]);

  const newMerchantsWithDistance = useMemo(() => {
    let list = newMerchants.map((m) => ({
      ...m,
      distanceKm: userPos && m.lat != null ? haversineKm(userPos.lat, userPos.lng, m.lat, m.lng) : null,
    }));

    // Même recherche texte que pour les sachets (ville/nom commerçant) — sans
    // ça, un lien "Villes" du footer vers une ville sans sachet actif (ex:
    // Steinfort) affichait quand même les nouveaux commerçants de TOUT le
    // Luxembourg à la place du message vide, ce qui n'a aucun rapport avec la
    // ville recherchée (trouvé en testant ce lien, 2026-12-07).
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((m) => {
        const city = m.city?.toLowerCase();
        return m.business_name?.toLowerCase().includes(q) || (city && (city.includes(q) || q.includes(city)));
      });
    }
    // Triés du plus proche au plus loin dès qu'une position est connue
    // (GPS ou ville recherchée) — pas de case "sort" dédiée ici comme pour
    // les vrais paniers, ce sous-ensemble reste toujours par proximité.
    if (userPos) {
      list = [...list].sort((a, b) => {
        if (a.distanceKm == null) return 1;
        if (b.distanceKm == null) return -1;
        return a.distanceKm - b.distanceKm;
      });
    }

    return list;
  }, [newMerchants, userPos, search]);

  // false = carte + feuille en aperçu (façon TGTG par défaut) ; true = liste
  // plein écran, carte masquée, bouton flottant "Carte" pour y revenir.
  const [showList, setShowList] = useState(false);

  const modals = (
    <>
      {viewingDetail && (
        <Suspense fallback={null}>
          <BagDetail
            bag={viewingDetail}
            user={user}
            distanceKm={viewingDetail.distanceKm}
            rating={ratings[viewingDetail.merchant_id]}
            isFavorite={favoriteIds.has(viewingDetail.merchant_id)}
            onToggleFavorite={user ? toggleFavorite : undefined}
            onBack={() => setViewingDetail(null)}
            onOpenMerchant={setViewingMerchant}
            onReserve={(bag, options) => {
              setViewingDetail(null);
              setReserving(bag);
              setReserveOptions(options || null);
            }}
          />
        </Suspense>
      )}
      {viewingMerchant && (
        <Suspense fallback={null}>
          <MerchantProfile
            merchant={viewingMerchant}
            bags={(bags || []).filter((b) => b.merchant_id === viewingMerchant.id)}
            rating={ratings[viewingMerchant.id]}
            distanceKm={userPos && viewingMerchant.lat != null ? haversineKm(userPos.lat, userPos.lng, viewingMerchant.lat, viewingMerchant.lng) : null}
            onBack={() => setViewingMerchant(null)}
            onOpenBag={(bag) => {
              setViewingMerchant(null);
              setViewingDetail(bag);
            }}
          />
        </Suspense>
      )}
      <ReserveModal
        bag={reserving}
        user={user}
        initialQty={reserveOptions?.qty}
        initialPaymentChoice={reserveOptions?.paymentChoice}
        onClose={() => setReserving(null)}
        onReserved={refresh}
        onOpenLegal={onOpenLegal}
      />
      {showCategoryPicker && (
        <CategoryPicker categories={categories} setCategories={setCategories} onClose={() => setShowCategoryPicker(false)} />
      )}
    </>
  );

  // Portée directement dans document.body : sur l'onglet Parcourir, ces
  // modales seraient sinon imbriquées dans .browse-map-page (position:
  // fixed) qui contient la carte Leaflet — les panneaux/contrôles internes
  // de Leaflet ont des z-index très élevés qui pouvaient malgré tout passer
  // par-dessus (confirmé sur Chrome et Safari), même avec un contexte
  // d'empilement local sur le conteneur de la carte. Un portail évite le
  // problème à la racine : ces éléments ne sont plus du tout descendants de
  // .browse-map-page dans le DOM.
  const modalsPortal = createPortal(modals, document.body);

  // Onglet "Parcourir" façon TGTG : carte plein écran avec une feuille de
  // résultats en bas, repliable — pas la page Découvrir avec sa carte
  // encastrée au milieu du contenu éditorial (bannière d'impact, carrousels).
  if (compact) {
    return (
      <div className="browse-map-page">
        <div className="browse-topbar">
          <div className="browse-search-row">
            <input
              type="text"
              placeholder={t("filters.search")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button className="browse-locate-btn" onClick={handleLocate} aria-label={t("filters.useLocation")}>
              {geoStatus === "loading" ? "…" : "📍"}
            </button>
          </div>
          <div className="browse-chip-row">
            <button className={`chip-btn ${categories.length ? "active" : ""}`} onClick={() => setShowCategoryPicker(true)}>
              {categories.length === 0 && t("filters.allCategories")}
              {categories.length === 1 && t(`merchant.category.${categories[0]}`)}
              {categories.length > 1 && `${categories.length} ${t("filters.categoriesCount")}`}
              {" "}⌄
            </button>
            <select value={sort} onChange={(e) => setSort(e.target.value)}>
              <option value="recent">{t("filters.sortRecent")}</option>
              <option value="price">{t("filters.sortPrice")}</option>
              <option value="distance">{t("filters.sortDistance")}</option>
            </select>
            <select value={pickupTime} onChange={(e) => setPickupTime(e.target.value)}>
              <option value="">{t("filters.pickupTime")}</option>
              <option value="today">{t("filters.pickupToday")}</option>
              <option value="tomorrow">{t("filters.pickupTomorrow")}</option>
            </select>
            <select value={diet} onChange={(e) => setDiet(e.target.value)}>
              <option value="">{t("filters.allDiets")}</option>
              <option value="vegetarian">{t("diet.vegetarian")}</option>
              <option value="vegan">{t("diet.vegan")}</option>
            </select>
          </div>
        </div>

        <div className={`browse-map-area ${showList ? "hidden" : ""}`}>
          {bags && (
            <Suspense fallback={null}>
              <MapView bags={filtered} userPos={userPos} invalidateKey={showList} />
            </Suspense>
          )}
        </div>

        <div className={`browse-sheet ${showList ? "full" : ""}`}>
          <button className="browse-sheet-handle" onClick={() => setShowList((v) => !v)} aria-label="toggle">
            <span />
          </button>
          <button className="browse-sheet-header" onClick={() => setShowList((v) => !v)}>
            {bags === null
              ? t("public.loading")
              : `${filtered.length} ${filtered.length === 1 ? t("browse.result") : t("browse.results")}`}
          </button>
          <div className="browse-sheet-body">
            {bags !== null && !filtered.length && <div className="empty">{t("public.empty")}</div>}
            {filtered.map((bag) => (
              <BagCard
                key={bag.id}
                bag={bag}
                onReserve={(bag) => {
                  setReserving(bag);
                  setReserveOptions(null);
                }}
                onOpenDetail={setViewingDetail}
                distanceKm={bag.distanceKm}
                onToggleFavorite={user ? toggleFavorite : undefined}
                isFavorite={favoriteIds.has(bag.merchant_id)}
                rating={ratings[bag.merchant_id]}
              />
            ))}
          </div>
        </div>

        {showList && (
          <button className="browse-map-fab" onClick={() => setShowList(false)}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
              <line x1="9" y1="3" x2="9" y2="18" />
              <line x1="15" y1="6" x2="15" y2="21" />
            </svg>
            {t("browse.showMap")}
          </button>
        )}

        {modalsPortal}
      </div>
    );
  }

  const locationPickerButton = (
    <button className="location-picker" onClick={() => setShowLocationPicker(true)}>
      <svg className="location-picker-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#EFE6D3" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
        <circle cx="12" cy="10" r="3" />
      </svg>
      {geoStatus === "loading" ? (
        t("filters.locating")
      ) : userPos ? (
        <>
          <b>{t("filters.currentPosition")}</b>
          {userPosLabel && <span className="location-picker-value">{userPosLabel}</span>}
        </>
      ) : (
        t("filters.useLocation")
      )}
    </button>
  );

  return (
    <div>
      {showLocationPicker &&
        createPortal(
          <LocationPicker
            onSelect={(pos, label) => {
              handleSelectPlace(pos, label);
              setShowLocationPicker(false);
            }}
            onLocate={handleLocate}
            onClose={() => setShowLocationPicker(false)}
          />,
          document.body
        )}
      {!compact && (
        <>
          <div className="home-hero">
            <div className="home-hero-text">
              <span className="home-hero-overline">{t("public.overline")}</span>
              <h1 className="page-title">{t("public.title")}</h1>
              <p className="page-sub">{t("public.sub")}</p>
              <div className="home-hero-search-row">
                <svg
                  className="home-hero-search-icon"
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#16232C"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="text"
                  placeholder={t("public.citySearchPlaceholder")}
                  value={heroPlaceQuery}
                  onChange={(e) => setHeroPlaceQuery(e.target.value)}
                />
                {heroPlaceQuery && (
                  <button
                    type="button"
                    className="home-hero-search-clear"
                    aria-label={t("public.citySearchPlaceholder")}
                    onClick={() => setHeroPlaceQuery("")}
                  >
                    ✕
                  </button>
                )}
                {!heroPlaceSearching && heroPlaceResults.length > 0 && (
                  <ul className="home-hero-search-results">
                    {heroPlaceResults.map((place, i) => (
                      <li key={`${place.label}-${i}`}>
                        <button type="button" onClick={() => handleHeroPlaceSelect(place)}>
                          {place.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {locationPickerButton}
            </div>
            <div className="home-hero-visual" />
          </div>

          <ImpactBanner />
          <CategoryIconRow
            category={category}
            setCategory={setCategory}
            diet={diet}
            setDiet={setDiet}
            pickupTime={pickupTime}
            setPickupTime={setPickupTime}
            snackOnly={snackOnly}
            setSnackOnly={setSnackOnly}
            bags={bags}
          />
        </>
      )}

      {!compact && showCarousel && (
        <div className="carousel-section">
          <h2>{t("public.closingSoon")}</h2>
          <div className="carousel-track">
            {closingSoon.map((bag) => (
              <div className="carousel-card" key={bag.id}>
                <BagCard
                  bag={bag}
                  onReserve={(bag) => {
                  setReserving(bag);
                  setReserveOptions(null);
                }}
                  onOpenDetail={setViewingDetail}
                  distanceKm={bag.distanceKm}
                  onToggleFavorite={user ? toggleFavorite : undefined}
                  isFavorite={favoriteIds.has(bag.merchant_id)}
                  rating={ratings[bag.merchant_id]}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {!compact && soldOutToday.length > 0 && (
        <div className="carousel-section">
          <h2>{t("public.soldOutToday")}</h2>
          <div className="carousel-track">
            {soldOutTodayWithDistance.map((bag) => (
              <div className="carousel-card" key={bag.id}>
                <BagCard
                  bag={bag}
                  onReserve={(bag) => {
                  setReserving(bag);
                  setReserveOptions(null);
                }}
                  onOpenDetail={setViewingDetail}
                  distanceKm={bag.distanceKm}
                  onToggleFavorite={user ? toggleFavorite : undefined}
                  isFavorite={favoriteIds.has(bag.merchant_id)}
                  rating={ratings[bag.merchant_id]}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {!compact && bags !== null && bags.length === 0 && <MissionIntro />}

      <div className="grid" id="discover-results">
        {bags === null ? (
          <>
            <span className="sr-only" role="status">{t("public.loading")}</span>
            {Array.from({ length: 9 }).map((_, i) => <BagCardSkeleton key={i} />)}
          </>
        ) : (
          <>
            {!filtered.length && !newMerchantsWithDistance.length && <div className="empty">{t("public.empty")}</div>}
            {filtered.map((bag) => (
              <BagCard
                key={bag.id}
                bag={bag}
                onReserve={(bag) => {
                  setReserving(bag);
                  setReserveOptions(null);
                }}
                onOpenDetail={setViewingDetail}
                distanceKm={bag.distanceKm}
                onToggleFavorite={user ? toggleFavorite : undefined}
                isFavorite={favoriteIds.has(bag.merchant_id)}
                rating={ratings[bag.merchant_id]}
              />
            ))}
            {/* Mélangés directement dans la grille, comme des vrais paniers
                (façon Too Good To Go — capture de référence fournie par
                l'utilisateur) plutôt que relégués à un carousel séparé —
                ignorent volontairement les filtres catégorie/régime,
                puisqu'un commerçant sans panier n'a pas encore de catégorie
                à filtrer. */}
            {newMerchantsWithDistance.map((m) => (
              <MerchantPlaceholderCard
                key={m.id}
                merchant={m}
                distanceKm={m.distanceKm}
                onOpen={setViewingMerchant}
                onToggleFavorite={user ? toggleFavorite : undefined}
                isFavorite={favoriteIds.has(m.id)}
              />
            ))}
          </>
        )}
      </div>
      {modalsPortal}
    </div>
  );
}
