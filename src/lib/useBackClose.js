import { useEffect, useRef } from "react";

// Compteur partagé par toute l'app (un seul module chargé) — donne à chaque
// écran plein écran ouvert un niveau de profondeur unique, pour gérer le cas
// où deux sont ouverts en même temps (ex. BagDetail → tap sur l'adresse →
// MerchantProfile par-dessus, sans que BagDetail se démonte, voir
// BagDetail.jsx/onOpenMerchant). Sans ça, un seul retour arrière fermerait
// les deux à la fois au lieu du seul écran du dessus.
let depth = 0;

// En PWA installée (plein écran, sans barre de navigateur), le geste/bouton
// "retour" natif du téléphone n'a aucune entrée d'historique à consommer
// tant qu'un écran plein écran (BagDetail, MerchantProfile...) n'en a pas
// explicitement poussé une — sans ça, ce geste ferme directement l'app au
// lieu de juste refermer l'écran courant (signalé par l'utilisateur le
// 2026-11-29, repéré sur la fiche commerçant, même défaut présent partout).
//
// `requestClose` est ce que les boutons "retour" visibles de l'app doivent
// appeler à la place de fermer directement — passe par l'historique pour
// que le geste natif et le bouton visible suivent exactement le même
// chemin, jamais de désynchronisation entre les deux.
export function useBackClose(onClose) {
  const myDepthRef = useRef(null);

  useEffect(() => {
    depth += 1;
    myDepthRef.current = depth;
    window.history.pushState({ reliefDepth: myDepthRef.current }, "");

    function onPopState(e) {
      const newDepth = e.state?.reliefDepth ?? 0;
      // On ne ferme que si on est repassé EN DESSOUS de son propre niveau —
      // un retour qui s'arrête pile sur ce niveau (cas d'un écran encore
      // plus profond qui vient de se fermer) ne doit pas nous fermer aussi.
      if (newDepth < myDepthRef.current) onClose();
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function requestClose() {
    window.history.back();
  }

  return requestClose;
}
