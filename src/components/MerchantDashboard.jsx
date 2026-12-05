import { useEffect, useState } from "react";
import { useI18n } from "../lib/i18n.jsx";
import { supabase } from "../lib/supabase";
import { geocodeAddress } from "../lib/geolocation";
import { updateMerchantCoordinates, getMerchantLocations } from "../lib/merchants";
import { loadMerchantBags, publishBag, uploadBagPhoto } from "../lib/bags";
import AddLocationForm from "./AddLocationForm.jsx";
import { getRecentSoldCount } from "../lib/merchantStats";
import { notifyNewBag } from "../lib/notify";
import { getErrorMessage } from "../lib/auth";
import { arePaymentsLive } from "../lib/payments";
import { loadBagTemplates, createBagTemplate, deleteBagTemplate } from "../lib/bagTemplates";
import MerchantLogoUpload from "./MerchantLogoUpload.jsx";
import MerchantBannerUpload from "./MerchantBannerUpload.jsx";
import MerchantStats from "./MerchantStats.jsx";
import MerchantBagRow from "./MerchantBagRow.jsx";
import PickupCodeLookup from "./PickupCodeLookup.jsx";
import MerchantRegistrationForm from "./MerchantRegistrationForm.jsx";
import NotificationToggle from "./NotificationToggle.jsx";
import StripeConnectPanel from "./StripeConnectPanel.jsx";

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

export default function MerchantDashboard({ user, merchant, onMerchantChanged }) {
  const { t } = useI18n();
  const [form, setForm] = useState(emptyForm);
  const [priceTouched, setPriceTouched] = useState(false);

  // Filet de rattrapage : un commerçant inscrit pendant que le géocodage
  // était cassé (préfixe "L-" envoyé à Nominatim, voir geolocation.js) reste
  // sans lat/lng pour toujours, sans qu'aucun commerçant ni l'admin ne le
  // sache jamais. Retente en silence à chaque ouverture du dashboard tant
  // que les coordonnées manquent — aucune action requise de personne, et
  // s'arrête de lui-même dès que ça réussit (merchant.lat n'est plus null).
  useEffect(() => {
    if (merchant.lat != null || !merchant.address) return;
    let cancelled = false;
    geocodeAddress(merchant.address, merchant.postal_code, merchant.city).then((coords) => {
      if (!coords || cancelled) return;
      updateMerchantCoordinates(merchant.id, coords.lat, coords.lng)
        .then(() => !cancelled && onMerchantChanged())
        .catch(() => {});
    });
    return () => {
      cancelled = true;
    };
  }, [merchant.id, merchant.lat, merchant.address]);
  const [photo, setPhoto] = useState(null);
  const [msg, setMsg] = useState(null);
  const [myBags, setMyBags] = useState([]);
  const [statsKey, setStatsKey] = useState(0);
  const [editingInfo, setEditingInfo] = useState(false);
  // Prix conseillé façon TGTG : -70% tant que le commerçant vend peu, -50%
  // au-delà d'un certain volume (voir getRecentSoldCount) — sert uniquement
  // de suggestion par défaut, jamais imposé (voir setOriginalPrice). Seuil
  // configurable par le commerçant lui-même (merchant.dynamic_pricing_threshold,
  // schema-v19) plutôt que fixe : un seuil unique mal calibré pour tous
  // déclenchait le mécanisme trop tôt pour un commerçant qui débute, avant
  // même d'avoir construit une base de clients fidèles à -70%. NULL = désactivé,
  // toujours -70% suggéré.
  const [recentSoldCount, setRecentSoldCount] = useState(0);
  // Démarre à true (pas de bandeau tant qu'on n'a pas confirmé le contraire)
  // — contrairement à ReserveModal, ici un faux négatif temporaire n'a pas
  // de conséquence grave (c'est juste un message d'info pour le commerçant,
  // pas un garde-fou de paiement), donc pas besoin du fail-closed.
  const [paymentsLive, setPaymentsLive] = useState(true);
  // Modèles de paniers (demande PAUL, pilotes Foetz/Kirchberg, 2026-11-24) :
  // publier le même panier chaque soir sans retaper titre/prix/horaire —
  // un clic sur un modèle pré-remplit tout sauf la quantité, qui change
  // chaque jour et reste donc toujours à saisir à la main.
  const [templates, setTemplates] = useState([]);

  // Phase 3 (plusieurs points de vente sous une seule entité) : chaque
  // point de vente gère ses propres paniers séparément (voir loadMerchantBags,
  // v45) — les stats/seuil de prix dynamique restent agrégés au niveau
  // entité (merchantStats.js, inchangé). selectedLocationId démarre sur
  // user.id : pour une entité à un seul point de vente (le cas de tout le
  // monde aujourd'hui), c'est déjà son id puisque la migration v45 a
  // réutilisé le même id pour le premier point de vente de chacun.
  const [locations, setLocations] = useState([]);
  const [selectedLocationId, setSelectedLocationId] = useState(user.id);
  const [addingLocation, setAddingLocation] = useState(false);

  useEffect(() => {
    getMerchantLocations(user.id).then((locs) => {
      setLocations(locs);
      if (locs.length && !locs.some((l) => l.id === selectedLocationId)) {
        setSelectedLocationId(locs[0].id);
      }
    });
  }, [user.id]);

  async function refreshMyBags() {
    setMyBags(await loadMerchantBags(selectedLocationId));
    setStatsKey((k) => k + 1);
  }

  useEffect(() => {
    arePaymentsLive().then(setPaymentsLive);
  }, []);

  useEffect(() => {
    loadBagTemplates(user.id).then(setTemplates).catch(() => {});
  }, [user.id]);

  useEffect(() => {
    refreshMyBags();
    if (merchant?.dynamic_pricing_threshold != null) {
      getRecentSoldCount(user.id)
        .then(setRecentSoldCount)
        .catch(() => {}); // best-effort : le prix conseillé retombe sur -70% par défaut si l'appel échoue
    }
  }, [user.id, merchant?.dynamic_pricing_threshold, selectedLocationId]);

  // Sans ça, une réservation client (qui décrémente quantity_left) ne se
  // reflétait ici qu'après un rechargement manuel de la page — même pattern
  // que PublicView.jsx, mais un simple refetch complet suffit vu la taille
  // de la liste (les sachets d'un seul commerçant), pas besoin de fusion
  // manuelle événement par événement.
  //
  // Filtre côté client plutôt que le `filter: merchant_id=eq...` côté
  // serveur de postgres_changes — ce dernier s'est révélé peu fiable en
  // pratique (silencieux, aucune erreur, mais aucun événement reçu), alors
  // que l'abonnement sans filtre fonctionne de façon confirmée dans
  // PublicView.jsx. On reçoit donc les changements de tous les commerçants
  // et on ignore ceux qui ne nous concernent pas.
  useEffect(() => {
    const channel = supabase
      .channel(`merchant-bags-${selectedLocationId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "bags" }, (payload) => {
        const row = payload.new?.id ? payload.new : payload.old;
        if (row?.location_id === selectedLocationId) refreshMyBags();
      })
      .subscribe();

    return () => supabase.removeChannel(channel);
  }, [selectedLocationId]);

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  // Le prix réduit se calcule automatiquement (÷3 en dessous du seuil choisi
  // par le commerçant, ÷2 au-delà, mécanique exacte de TGTG — voir
  // suggestPrice) tant que le commerçant n'a pas modifié ce champ lui-même —
  // sitôt qu'il y touche, on respecte son choix et on arrête de l'écraser.
  function setOriginalPrice(value) {
    const threshold = merchant?.dynamic_pricing_threshold;
    const divisor = threshold != null && recentSoldCount >= threshold ? 2 : 3;
    setForm((f) => ({
      ...f,
      originalPrice: value,
      price: priceTouched ? f.price : value ? suggestPrice(parseFloat(value), divisor) : f.price,
    }));
  }

  // Reproduit le calcul observé sur 4 vrais sachets TGTG (captures fournies) :
  // le prix normal divisé par 3 (palier de base, ≈ -66,7%) ou par 2 (palier
  // haut volume, -50%) donne une valeur brute, mais TGTG n'affiche JAMAIS ce
  // brut tel quel — les 4 exemples réels se terminent tous par ,49 / ,95 ou
  // ,99 (jamais un centime arbitraire du type ,67). On arrondit donc au prix
  // "charme" le plus proche parmi ces trois terminaisons plutôt qu'au centime
  // près. Ex. 14,85€÷3 = 4,95€ pile (déjà dans le catalogue) ; 9€÷3 = 3,00€
  // brut → 2,99€ est la terminaison la plus proche ; 15€÷2 = 7,50€ brut →
  // 7,49€ la plus proche.
  function suggestPrice(original, divisor) {
    const rawCents = (original * 100) / divisor;
    const wholeEuros = Math.floor(rawCents / 100);
    const candidates = [];
    for (let e = wholeEuros - 1; e <= wholeEuros + 1; e++) {
      for (const ending of [49, 95, 99]) candidates.push(e * 100 + ending);
    }
    let cents = candidates.reduce((best, c) => (Math.abs(c - rawCents) < Math.abs(best - rawCents) ? c : best));
    // Plancher à 399 (3,99€) : en dessous, les frais de paiement fixes
    // rendent la vente non rentable (même seuil que la validation dans
    // handlePublish) — un prix normal trop bas ne doit jamais suggérer un prix invalide.
    cents = Math.max(399, cents);
    return (cents / 100).toFixed(2);
  }

  function setPrice(value) {
    setPriceTouched(true);
    set("price", value);
  }

  // Végan implique végétarien — coché automatiquement pour éviter d'avoir à
  // cocher les deux cases séparément (l'inverse n'est pas vrai, décocher
  // végan ne touche pas à végétarien).
  function setVegan(checked) {
    setForm((f) => ({ ...f, vegan: checked, vegetarian: checked ? true : f.vegetarian }));
  }

  // Comme chez TGTG, "Snack" est une des 6 catégories au même titre que
  // Boulangerie ou Épicerie — pas une case à cocher séparée. On synchronise
  // donc bags.snack (dont dépend le filtre Snacks de Découvrir) sur la
  // catégorie choisie, dans les deux sens, plutôt que de garder une case
  // dédiée qui pourrait se retrouver en contradiction avec la catégorie.
  // Le régime (végétarien/végan) reste lui une case indépendante : chez TGTG
  // aussi, c'est un filtre à part de la catégorie, pas une des 6 valeurs —
  // un sachet "Boulangerie" peut très bien être végétarien.
  function setCategory(value) {
    setForm((f) => ({ ...f, category: value, snack: value === "snack" }));
  }

  // "18:30" + aujourd'hui -> "2026-11-24T18:30", au format attendu par un
  // <input type="datetime-local"> — en heure locale du commerçant, jamais
  // UTC (new Date().setHours() travaille déjà en heure locale).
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

  // Tout pré-rempli sauf la quantité (vidée exprès) et l'attestation DLC
  // (remise à zéro exprès) : la quantité change chaque jour, et
  // l'attestation doit rester un vrai geste conscient à chaque publication,
  // pas quelque chose qu'un modèle pourrait pré-cocher silencieusement.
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

  // Enregistre tel quel ce qui est actuellement rempli dans le formulaire —
  // pas de formulaire séparé à remplir une deuxième fois pour créer un
  // modèle, juste "ce panier-ci, à republier pareil demain".
  async function handleSaveAsTemplate() {
    if (!form.title || !form.start || !form.end) {
      setMsg({ type: "error", text: "Remplis au moins le titre et l'horaire avant d'enregistrer ce modèle." });
      return;
    }
    try {
      const tpl = await createBagTemplate({
        merchant_id: user.id,
        title: form.title.trim(),
        category: form.category,
        description: form.desc.trim(),
        price_cents: Math.round(parseFloat(form.price || "0") * 100),
        original_price_cents: form.originalPrice ? Math.round(parseFloat(form.originalPrice) * 100) : null,
        pickup_start_time: timeOf(form.start),
        pickup_end_time: timeOf(form.end),
        container_provided: form.containerProvided,
        bag_provided: form.bagProvided,
        vegetarian: form.vegetarian,
        vegan: form.vegan,
        snack: form.snack,
      });
      setTemplates((list) => [...list, tpl]);
      setMsg({ type: "success", text: "Modèle enregistré." });
    } catch (err) {
      setMsg({ type: "error", text: getErrorMessage(err) });
    }
  }

  async function handleDeleteTemplate(id) {
    setTemplates((list) => list.filter((t) => t.id !== id));
    try {
      await deleteBagTemplate(id);
    } catch {
      loadBagTemplates(user.id).then(setTemplates).catch(() => {});
    }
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
    // Un modèle appliqué tard dans la journée peut pré-remplir un horaire de
    // retrait déjà passé pour aujourd'hui (voir applyTemplate) — on bloque
    // plutôt que de publier un sachet que personne ne pourra jamais venir
    // chercher à temps.
    if (new Date(form.end) <= new Date()) {
      setMsg({ type: "error", text: t("merchant.f.pickupInPast") });
      return;
    }
    // Attestation légale obligatoire (CGU commerçant, article 3) — bloque la
    // publication plutôt que de se reposer uniquement sur le texte des CGU,
    // jamais relu à chaque sachet publié.
    if (!form.dlcConfirmed) {
      setMsg({ type: "error", text: t("merchant.f.dlcConfirmedRequired") });
      return;
    }
    // En dessous de ce seuil, les frais fixes de traitement Stripe (~0,25-0,35€,
    // incompressibles quel que soit le prestataire) mangent une part
    // disproportionnée de la commission — pas un problème de taux, un problème
    // structurel des petites transactions. 3,99€ reste cohérent avec le prix
    // d'entrée habituel chez TGTG.
    if (parseFloat(form.price || "0") < 3.99) {
      setMsg({ type: "error", text: "Le prix réduit doit être d'au moins 3,99€ (les frais de paiement fixes rendent les sachets moins chers non rentables)." });
      return;
    }
    // La photo est un plus, pas une condition pour publier — si son envoi
    // échoue (réseau, format...), le sachet part quand même sans elle plutôt
    // que de bloquer toute la publication pour un problème secondaire.
    let image_url = null;
    let photoFailed = false;
    if (photo) {
      try {
        image_url = await uploadBagPhoto(user.id, photo);
      } catch {
        photoFailed = true;
      }
    }

    try {
      const newBag = await publishBag({
        // merchant_id = l'entité (pour les stats/seuil de prix dynamique
        // agrégés, voir merchantStats.js, inchangé) ; location_id = le
        // point de vente sélectionné dans le sélecteur ci-dessous (Phase 3).
        merchant_id: user.id,
        location_id: selectedLocationId,
        title: form.title.trim(),
        category: form.category,
        description: form.desc.trim(),
        price_cents: Math.round(parseFloat(form.price || "0") * 100),
        original_price_cents: form.originalPrice ? Math.round(parseFloat(form.originalPrice) * 100) : null,
        quantity_total: parseInt(form.qty || "1", 10),
        quantity_left: parseInt(form.qty || "1", 10),
        // datetime-local ne porte aucune info de fuseau — new Date(...) l'interprète
        // dans le fuseau du navigateur (donc celui du commerçant), puis toISOString()
        // produit un horaire UTC correct. Envoyer form.start/form.end tels quels
        // faisait perdre le fuseau et stockait l'heure locale comme si elle était UTC.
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
          ? { type: "success", text: "Sachet publié ! (la photo n'a pas pu être envoyée — réessaie avec une autre photo si besoin)" }
          : { type: "success", text: "Sachet publié !" }
      );
      setForm(emptyForm);
      setPriceTouched(false);
      setPhoto(null);
      refreshMyBags();
    } catch (err) {
      setMsg({ type: "error", text: getErrorMessage(err) });
    }
  }

  return (
    <>
      {!paymentsLive && (
        <div className="panel" style={{ background: "rgba(232,163,61,0.14)", border: "1px solid rgba(232,163,61,0.3)" }}>
          <p className="page-sub" style={{ margin: 0, color: "var(--paper)" }}>
            {t("merchant.paymentsNotLive")}
          </p>
        </div>
      )}
      <div className="panel">
        <MerchantStats merchantId={user.id} refreshKey={statsKey} />
      </div>

      {merchant && <MerchantLogoUpload user={user} merchant={merchant} onUpdated={onMerchantChanged} />}
      {merchant && <MerchantBannerUpload user={user} merchant={merchant} onUpdated={onMerchantChanged} />}

      {merchant && !editingInfo && (
        <div className="panel">
          <h2>{merchant.business_name}</h2>
          <p className="page-sub" style={{ marginBottom: 12 }}>
            {[merchant.address, merchant.city].filter(Boolean).join(", ") || t("merchant.noAddressSet")}
          </p>
          <button className="btn secondary small" onClick={() => setEditingInfo(true)}>
            {t("merchant.editInfo")}
          </button>
        </div>
      )}
      {merchant && editingInfo && (
        <MerchantRegistrationForm
          user={user}
          merchant={merchant}
          onDone={() => {
            setEditingInfo(false);
            onMerchantChanged();
          }}
        />
      )}

      {/* Un commerçant déjà vérifié peut ajouter d'autres points de vente
          sous la même entité (même compte Stripe, même commission) sans
          repasser par une vérification admin — verified reste au niveau
          entité (voir merchants.js/v45), donc tout nouveau point de vente
          en hérite automatiquement. */}
      {merchant?.verified && !addingLocation && (
        <div className="panel">
          <h2>{t("merchant.locations.title")}</h2>
          {locations.length > 1 && (
            <div className="field">
              <label>{t("merchant.locations.select")}</label>
              <select value={selectedLocationId} onChange={(e) => setSelectedLocationId(e.target.value)}>
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.business_name} — {loc.city}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button className="btn secondary small" onClick={() => setAddingLocation(true)}>
            {t("merchant.locations.add")}
          </button>
        </div>
      )}
      {merchant?.verified && addingLocation && (
        <AddLocationForm
          merchantId={user.id}
          onDone={(newLoc) => {
            setLocations((list) => [...list, newLoc]);
            setSelectedLocationId(newLoc.id);
            setAddingLocation(false);
          }}
          onCancel={() => setAddingLocation(false)}
        />
      )}

      {merchant?.verified && (
        <div className="panel">
          <h2>{t("merchant.notifTitle")}</h2>
          <p className="page-sub" style={{ marginBottom: 12 }}>
            {t("merchant.notifDesc")}
          </p>
          <NotificationToggle user={user} />
        </div>
      )}

      {merchant?.verified && <StripeConnectPanel merchant={merchant} />}

      {merchant && !merchant.verified && (
        <div className="panel">
          <h2>{t("merchant.verification.pendingTitle")}</h2>
          <p className="page-sub">{t("merchant.verification.pendingDesc")}</p>
        </div>
      )}

      {merchant?.verified && (
      <div className="panel">
        <h2>{t("merchant.newBag")}</h2>
        {templates.length > 0 && (
          <div style={{ marginBottom: 16 }}>
            <p className="field-hint" style={{ marginBottom: 8 }}>{t("merchant.templates.pick")}</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {templates.map((tpl) => (
                <span key={tpl.id} className="pill-base chip-pill-outline" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  <button type="button" onClick={() => applyTemplate(tpl)} style={{ background: "none", border: "none", color: "inherit", font: "inherit", cursor: "pointer", padding: 0 }}>
                    {tpl.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteTemplate(tpl.id)}
                    aria-label={t("merchant.templates.delete")}
                    style={{ background: "none", border: "none", color: "inherit", cursor: "pointer", padding: 0, opacity: 0.6 }}
                  >
                    ✕
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="two-col">
          <div className="field">
            <label>{t("merchant.f.title")}</label>
            <input value={form.title} onChange={(e) => set("title", e.target.value)} placeholder="Panier boulangerie du soir" />
          </div>
          <div className="field">
            <label>{t("merchant.f.category")}</label>
            <select value={form.category} onChange={(e) => setCategory(e.target.value)}>
              <option value="plats_prepares">{t("merchant.category.plats_prepares")}</option>
              <option value="boulangerie">{t("merchant.category.boulangerie")}</option>
              <option value="sushi">{t("merchant.category.sushi")}</option>
              <option value="epicerie">{t("merchant.category.epicerie")}</option>
              <option value="snack">{t("merchant.category.snack")}</option>
              <option value="sandwichs">{t("merchant.category.sandwichs")}</option>
            </select>
          </div>
        </div>
        <div className="field">
          <label>{t("merchant.f.desc")}</label>
          <textarea value={form.desc} onChange={(e) => set("desc", e.target.value)} placeholder="Ce que contient le sachet, en général" />
        </div>
        <div className="two-col">
          <div className="field">
            <label>{t("merchant.f.originalPrice")}</label>
            <input
              type="number"
              min="0"
              step="0.5"
              value={form.originalPrice}
              onChange={(e) => setOriginalPrice(e.target.value)}
              placeholder={t("merchant.f.originalPricePlaceholder")}
            />
            <span className="field-hint">{t("merchant.f.originalPriceHint")}</span>
          </div>
          <div className="field">
            <label>{t("merchant.f.price")}</label>
            <input type="number" min="3.99" step="0.5" value={form.price} onChange={(e) => setPrice(e.target.value)} />
            {merchant?.dynamic_pricing_threshold != null && recentSoldCount >= merchant.dynamic_pricing_threshold && (
              <span className="field-hint">
                {t("merchant.f.priceHint50Prefix")} {merchant.dynamic_pricing_threshold} {t("merchant.f.priceHint50Suffix")}
              </span>
            )}
          </div>
        </div>
        <div className="two-col">
          <div className="field">
            <label>{t("merchant.f.qty")}</label>
            <input type="number" min="1" step="1" value={form.qty} onChange={(e) => set("qty", e.target.value)} />
          </div>
        </div>
        <div className="two-col">
          <div className="field">
            <label>{t("merchant.f.start")}</label>
            <input type="datetime-local" value={form.start} onChange={(e) => set("start", e.target.value)} />
          </div>
          <div className="field">
            <label>{t("merchant.f.end")}</label>
            <input type="datetime-local" value={form.end} onChange={(e) => set("end", e.target.value)} />
          </div>
        </div>
        <label className="checkbox-field">
          <input type="checkbox" checked={form.recurring} onChange={(e) => set("recurring", e.target.checked)} />
          <span>
            {t("merchant.f.recurring")}
            <span className="field-hint" style={{ display: "block" }}>{t("merchant.f.recurringHint")}</span>
          </span>
        </label>

        <label className="checkbox-field">
          <input type="checkbox" checked={form.containerProvided} onChange={(e) => set("containerProvided", e.target.checked)} />
          <span>{t("merchant.f.containerProvided")}</span>
        </label>

        <label className="checkbox-field">
          <input type="checkbox" checked={form.bagProvided} onChange={(e) => set("bagProvided", e.target.checked)} />
          <span>{t("merchant.f.bagProvided")}</span>
        </label>

        <label className="checkbox-field">
          <input type="checkbox" checked={form.vegetarian} onChange={(e) => set("vegetarian", e.target.checked)} />
          <span>{t("merchant.f.vegetarian")}</span>
        </label>

        <label className="checkbox-field">
          <input type="checkbox" checked={form.vegan} onChange={(e) => setVegan(e.target.checked)} />
          <span>{t("merchant.f.vegan")}</span>
        </label>

        <div className="field">
          <label>{t("merchant.f.photo")}</label>
          <input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files[0] || null)} />
        </div>

        <label className="checkbox-field">
          <input type="checkbox" checked={form.dlcConfirmed} onChange={(e) => set("dlcConfirmed", e.target.checked)} />
          <span>
            {t("merchant.f.dlcConfirmed")}
            <span className="field-hint" style={{ display: "block" }}>{t("merchant.f.dlcConfirmedHint")}</span>
          </span>
        </label>

        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button className="btn" onClick={handlePublish}>
            {t("merchant.publish")}
          </button>
          <button className="btn secondary" type="button" onClick={handleSaveAsTemplate}>
            {t("merchant.templates.saveAsTemplate")}
          </button>
        </div>
        {msg && <p className={msg.type === "error" ? "error-msg" : "success-msg"}>{msg.text}</p>}
      </div>
      )}

      {merchant?.verified && (
        <div className="panel">
          <PickupCodeLookup onChanged={refreshMyBags} />
        </div>
      )}

      <div className="panel">
        <h2>{t("merchant.mine")}</h2>
        {locations.length > 1 && (
          <p className="page-sub" style={{ marginTop: -8, marginBottom: 12 }}>
            {locations.find((l) => l.id === selectedLocationId)?.business_name}
          </p>
        )}
        {!myBags.length ? (
          <span className="page-sub">{t("merchant.none")}</span>
        ) : (
          myBags.map((b) => <MerchantBagRow key={b.id} bag={b} onChanged={refreshMyBags} />)
        )}
      </div>
    </>
  );
}
