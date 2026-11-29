import { Component } from "react";

// Sans ça, une exception non interceptée dans le rendu de N'IMPORTE QUEL
// composant démonte tout l'arbre React (comportement par défaut depuis
// React 16) — l'utilisateur se retrouve sur un écran blanc muet, sans
// explication ni moyen de s'en sortir autrement qu'en fermant l'app.
// Repéré lors de l'audit sécurité du 2026-11-29 : aucun composant de ce
// type n'existait, alors que 3 régressions réelles ont été shippées cette
// seule session (payments_live disparu, bouton retour PWA jamais branché,
// CSS MerchantProfile hérité par erreur) — exactement le genre d'erreur
// qu'un Error Boundary transforme en message lisible plutôt qu'en page
// blanche pour l'utilisateur touché.
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    // Pas de remontée vers un service externe (pas de Sentry/équivalent
    // configuré sur ce projet) — au moins visible dans les logs du
    // navigateur/Clarity en attendant.
    console.error("Erreur non interceptée :", error, info);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div
        style={{
          minHeight: "100vh",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 16,
          padding: 24,
          textAlign: "center",
          background: "var(--navy)",
          color: "var(--paper)",
        }}
      >
        <p style={{ fontFamily: "'Fraunces', serif", fontSize: 20, fontWeight: 560, margin: 0 }}>
          Une erreur est survenue
        </p>
        <p className="page-sub" style={{ margin: 0, maxWidth: 320 }}>
          Recharge la page pour continuer — si le problème persiste, contacte-nous via la bulle de discussion.
        </p>
        <button className="btn" onClick={() => window.location.reload()}>
          Recharger la page
        </button>
      </div>
    );
  }
}
