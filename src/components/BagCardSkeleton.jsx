// Réserve la même hauteur qu'une vraie BagCard (.thumb 150px + le corps
// texte) pendant le chargement, pour que l'arrivée des vraies cartes ne
// décale plus rien — voir l'audit CLS du 2026-12-07 : #discover-results
// passait de ~150px (juste le texte "Chargement…") à 1560px d'un coup,
// ce qui causait à lui seul la quasi-totalité du score CLS d'app.html.
export default function BagCardSkeleton() {
  return (
    <div className="card card-skeleton" aria-hidden="true">
      <div className="thumb skeleton-block" />
      <div className="body">
        <div className="skeleton-line skeleton-line-merchant" />
        <div className="skeleton-line skeleton-line-title" />
        <div className="skeleton-line skeleton-line-meta" />
        <div className="skeleton-line skeleton-line-price" />
      </div>
    </div>
  );
}
