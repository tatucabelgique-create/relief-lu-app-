import { useEffect, useState } from "react";
import { useI18n } from "../lib/i18n.jsx";
import { getImpactStats } from "../lib/impact";

const CACHE_KEY = "relief.impactStats";

function readCachedStats() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export default function ImpactBanner() {
  const { t } = useI18n();
  // Derniers chiffres connus (localStorage) affichés tout de suite, puis
  // remplacés par les vrais : sans ça le bandeau n'apparaissait qu'après la
  // requête Supabase et poussait toute la page vers le bas (principal
  // contributeur au CLS "pauvre" relevé par Clarity, 2026-11-30).
  const [stats, setStats] = useState(readCachedStats);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    getImpactStats()
      .then((s) => {
        setStats(s);
        try { localStorage.setItem(CACHE_KEY, JSON.stringify(s)); } catch {}
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  // Pendant le chargement, un bandeau de même taille réserve la place ; on
  // ne le retire qu'une fois sûr qu'il n'y a rien à afficher.
  if (!stats || !stats.bagsSaved) {
    if (loaded) return null;
    return (
      <div className="impact-banner impact-banner--placeholder" aria-hidden="true">
        <div className="item"><b>&nbsp;</b><span>&nbsp;</span></div>
        <div className="item"><b>&nbsp;</b><span>&nbsp;</span></div>
      </div>
    );
  }

  return (
    <div className="impact-banner">
      <div className="item">
        <b>{stats.bagsSaved}</b>
        <span>{t("impact.bagsSaved")}</span>
      </div>
      <div className="item">
        <b>{stats.co2SavedKg} kg</b>
        <span>{t("impact.co2Saved")}</span>
      </div>
    </div>
  );
}
