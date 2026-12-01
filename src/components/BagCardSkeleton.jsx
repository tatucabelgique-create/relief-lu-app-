// Remplace le texte "Chargement…" pendant que loadActiveBags() répond —
// mesuré via Clarity (2026-12-01) : sans ça, le passage d'un simple bloc de
// texte (~140px) à la grille complète de cartes une fois les données
// arrivées causait le plus gros décalage visuel de la page (CLS "pauvre",
// 0,3). Réutilise les classes .card/.thumb/.body existantes (pas de
// nouvelles règles dupliquées) pour garantir exactement les mêmes
// dimensions que les vraies cartes — c'est ça qui supprime le saut, pas
// l'animation de pulsation en elle-même.
function SkeletonCard() {
  return (
    <div className="card card-skeleton" aria-hidden="true">
      <div className="thumb skeleton-block" />
      <div className="body">
        <div className="skeleton-line skeleton-line-sm" style={{ width: "50%" }} />
        <div className="skeleton-line skeleton-line-lg" style={{ width: "80%" }} />
        <div className="skeleton-line skeleton-line-sm" style={{ width: "65%" }} />
        <div className="row" style={{ marginTop: 10 }}>
          <div className="skeleton-line skeleton-line-sm" style={{ width: "30%", marginBottom: 0 }} />
        </div>
      </div>
    </div>
  );
}

// 6 cartes : assez pour remplir l'écran sur la plupart des tailles sans
// rendre une grille démesurée sur un grand écran desktop.
export default function BagCardSkeletonGrid() {
  return (
    <>
      {Array.from({ length: 6 }, (_, i) => (
        <SkeletonCard key={i} />
      ))}
    </>
  );
}
