import { useEffect, useState, lazy, Suspense } from "react";
import { LangProvider } from "./lib/i18n.jsx";
import { getCurrentUser, onAuthChange, consumePendingView, applySessionFromUrlHash } from "./lib/auth";
import { checkIsAdmin } from "./lib/admin";
import { trackEvent } from "./lib/analytics";
import { getMerchantOrNull, isRegistrationComplete } from "./lib/merchants";
import { captureReferralParam, claimReferral } from "./lib/referral";
import { resyncPushSubscription } from "./lib/push";
import Header from "./components/Header.jsx";
import BottomNav from "./components/BottomNav.jsx";
import PublicView from "./components/PublicView.jsx";
import AccountView from "./components/AccountView.jsx";
import FavoritesView from "./components/FavoritesView.jsx";
import PaymentResult from "./components/PaymentResult.jsx";
import CookieConsent, { reopenCookieConsent } from "./components/CookieConsent.jsx";
import InstallPrompt from "./components/InstallPrompt.jsx";
import SocialLinks from "./components/SocialLinks.jsx";

// Chargés à la demande plutôt qu'au premier affichage — espace commerçant,
// panneau admin et CGU (à eux seuls 68 Ko, voir LegalModal.jsx) ne servent
// jamais à un client qui ne fait que parcourir les paniers, mais gonflaient
// jusqu'ici le même bundle que tout le monde doit télécharger et analyser
// dès l'ouverture de l'app (820 Ko au build, INP pénalisé — voir l'audit
// Clarity du 2026-11-29). Chacun ne se charge que la première fois qu'il
// est réellement affiché.
const MerchantView = lazy(() => import("./components/MerchantView.jsx"));
const AdminView = lazy(() => import("./components/AdminView.jsx"));
const LegalModal = lazy(() => import("./components/LegalModal.jsx"));

export default function App() {
  const [view, setView] = useState("public");
  const [user, setUser] = useState(undefined); // undefined = loading, null = signed out
  // undefined = pas encore vérifié côté serveur, true/false = résultat confirmé
  // de is_admin() (voir lib/admin.js — jamais une comparaison d'email en local,
  // qui exposerait l'adresse admin dans le bundle JS public).
  const [isAdmin, setIsAdmin] = useState(undefined);
  const [legalModal, setLegalModal] = useState(null);
  const [paymentResult, setPaymentResult] = useState(null); // { reservationId, success }
  const [pendingReserveBagId, setPendingReserveBagId] = useState(null);
  const [authError, setAuthError] = useState(null);
  const [cardSetupMsg, setCardSetupMsg] = useState(null);
  // Incrémenté à chaque "SIGNED_IN" réel (voir handleUser plus bas) — fait
  // réapparaître le panneau cookies à chaque reconnexion, même si un choix
  // avait déjà été fait sur cet appareil (façon TGTG, demandé explicitement
  // plutôt qu'un choix mémorisé "pour toujours").
  const [cookieReaskSignal, setCookieReaskSignal] = useState(0);
  // undefined = pas encore vérifié, null = pas (encore) commerçant.
  // Récupéré ici (pas seulement dans MerchantView) pour pouvoir l'afficher
  // dans le header — sinon rien ne distingue visuellement un commerçant
  // inscrit d'un client normal une fois connecté.
  const [merchant, setMerchant] = useState(undefined);

  async function refreshMerchant(userId) {
    setMerchant(await getMerchantOrNull(userId));
  }

  // Supabase renvoie une erreur (lien expiré, déjà utilisé, scanné/consommé
  // automatiquement par un client email avant le vrai clic...) via le hash
  // ou les query params de l'URL — sans ça, l'échec est totalement silencieux
  // et l'app a juste l'air de "rester déconnectée" sans dire pourquoi.
  useEffect(() => {
    // Splash injecté en inline (voir app.html, avant tout JS) pour éviter un
    // flash au lancement en PWA — on le retire ici dès que React a pris la
    // main, avec un minimum d'affichage de 600ms pour éviter l'effet inverse
    // (un flash trop bref si l'app était déjà prête).
    const splash = document.getElementById("pwa-splash");
    if (!splash) return;
    const timer = setTimeout(() => {
      splash.style.opacity = "0";
      setTimeout(() => splash.remove(), 400);
    }, 600);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const searchParams = new URLSearchParams(window.location.search);
    const description =
      hashParams.get("error_description") || searchParams.get("error_description") || hashParams.get("error") || searchParams.get("error");
    if (description) {
      setAuthError(decodeURIComponent(description.replace(/\+/g, " ")));
      const url = new URL(window.location.href);
      url.hash = "";
      url.searchParams.delete("error");
      url.searchParams.delete("error_code");
      url.searchParams.delete("error_description");
      window.history.replaceState({}, "", url);
    }
  }, []);

  useEffect(() => {
    // Si l'onglet ciblé par le lien magique était déjà ouvert sur app.html
    // (plusieurs clics dans le même onglet), le navigateur peut mettre à jour
    // le fragment d'URL sans recharger la page — sans ça, les jetons du
    // nouveau clic ne sont jamais vus par Supabase (qui ne les lit qu'au
    // chargement initial). On les relit nous-mêmes à chaque changement.
    function handleHashChange() {
      applySessionFromUrlHash().catch((err) => console.error(err));
    }
    handleHashChange();
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  useEffect(() => {
    // Restaure la vue d'où la demande de lien magique est partie (espace
    // commerçant, favoris, compte, ou "reserve:<id>" pour rouvrir la modale
    // de réservation du sachet précis) — sinon on retombe sur "public" après
    // le clic, puisque la vue n'est qu'un state React, pas dans l'URL.
    function handleUser(u, event) {
      setUser(u);
      if (u) {
        // "SIGNED_IN" se déclenche aussi bien pour une toute première
        // inscription que pour une reconnexion classique — created_at est
        // fixé au moment de la demande du code (création du compte), tandis
        // que last_sign_in_at n'est fixé qu'à la validation du code, qui
        // peut arriver plusieurs minutes plus tard (le temps d'aller lire
        // l'email) : un écart de quelques secondes seulement ratait donc la
        // quasi-totalité des vraies inscriptions. Une reconnexion, elle,
        // arrive forcément des heures/jours après created_at.
        if (event === "SIGNED_IN") {
          const created = new Date(u.created_at).getTime();
          const lastSignIn = new Date(u.last_sign_in_at).getTime();
          if (Math.abs(lastSignIn - created) < 3600000) {
            trackEvent("CompleteRegistration");
          }
          // "SIGNED_IN" se déclenche aussi à chaque simple réouverture de
          // l'app tant qu'une session valide est déjà en local (voir
          // GoTrueClient _notifyAllSubscribers dans @supabase/auth-js) — pas
          // seulement à une vraie reconnexion. Le flag posé par logout()
          // (lib/auth.js) permet de ne redemander les cookies qu'après une
          // déconnexion explicite suivie d'une vraie reconnexion, comme
          // demandé ("après deconnection/connection"), jamais à une simple
          // réouverture de l'app déjà connectée.
          if (window.localStorage.getItem("relief-expect-reconnect") === "1") {
            window.localStorage.removeItem("relief-expect-reconnect");
            setCookieReaskSignal((n) => n + 1);
          }
        }
        const pendingView = consumePendingView();
        if (pendingView?.startsWith("reserve:")) {
          setView("public");
          setPendingReserveBagId(pendingView.slice("reserve:".length));
        } else if (pendingView) {
          setView(pendingView);
        }
      }
    }
    getCurrentUser().then((u) => handleUser(u));
    const {
      data: { subscription },
    } = onAuthChange(handleUser);
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (user) {
      refreshMerchant(user.id);
      claimReferral(user.id);
      resyncPushSubscription(user.id);
    } else {
      setMerchant(undefined);
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setIsAdmin(false);
      return;
    }
    let cancelled = false;
    setIsAdmin(undefined);
    checkIsAdmin().then((result) => {
      if (!cancelled) setIsAdmin(result);
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  // Ouvre directement un document légal via un lien partageable, ex: app.html?legal=cgu
  useEffect(() => {
    const legal = new URLSearchParams(window.location.search).get("legal");
    if (legal) setLegalModal(legal);
  }, []);

  // Ouvre directement une vue via un lien partageable, ex: app.html?view=merchant
  // (utilisé par le lien "Espace commerçant" de la landing page).
  useEffect(() => {
    const requestedView = new URLSearchParams(window.location.search).get("view");
    if (requestedView) setView(requestedView);
  }, []);

  // Lien de parrainage (?ref=<id du parrain>, voir InviteFriendsScreen.jsx)
  // — capturé dès le 1er chargement, même si l'ami n'a pas encore de
  // compte (claimReferral ne peut l'attacher qu'une fois connecté, voir
  // l'effet juste en dessous).
  useEffect(() => {
    captureReferralParam();
  }, []);

  // Retour de Stripe Checkout — voir success_url/cancel_url dans
  // create-checkout-session (Edge Function).
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reservationId = params.get("reservation");
    const paid = params.get("paid");
    if (reservationId && paid != null) {
      setPaymentResult({ reservationId, success: paid === "1" });
      const url = new URL(window.location.href);
      url.searchParams.delete("paid");
      url.searchParams.delete("reservation");
      window.history.replaceState({}, "", url);
    }
  }, []);

  // Retour de la session Stripe Checkout en mode "setup" (ajout d'une carte
  // enregistrée, voir success_url/cancel_url dans manage-payment-methods).
  // Ramène simplement sur Profil — la carte ajoutée apparaît déjà dans la
  // liste dès la réouverture de "Cartes de paiement" (nouvel appel à
  // listPaymentMethods), pas besoin de rouvrir l'écran automatiquement.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const cardSetup = params.get("card_setup");
    if (cardSetup != null) {
      setCardSetupMsg(cardSetup === "1" ? "success" : "cancelled");
      setView("account");
      const url = new URL(window.location.href);
      url.searchParams.delete("card_setup");
      window.history.replaceState({}, "", url);
    }
  }, []);

  return (
    <LangProvider>
      <div className="wrap">
        <Header view={view} user={user} merchant={merchant} isAdmin={isAdmin} onNavigate={setView} />

        {authError && (
          <div className="panel" style={{ borderColor: "var(--red)", marginBottom: 20 }}>
            <p className="error-msg" style={{ margin: 0 }}>
              Le lien de connexion n'a pas fonctionné ({authError}). Il est probablement expiré ou déjà utilisé — redemande un nouveau lien.
            </p>
            <button className="btn secondary small" style={{ marginTop: 10 }} onClick={() => setAuthError(null)}>
              ✕
            </button>
          </div>
        )}

        {cardSetupMsg && (
          <div className="panel" style={{ marginBottom: 20 }}>
            <p style={{ margin: 0 }}>
              {cardSetupMsg === "success" ? "Carte ajoutée avec succès." : "Ajout de carte annulé."}
            </p>
            <button className="btn secondary small" style={{ marginTop: 10 }} onClick={() => setCardSetupMsg(null)}>
              ✕
            </button>
          </div>
        )}
        {view === "public" && (
          <PublicView
            user={user}
            pendingReserveBagId={pendingReserveBagId}
            onPendingReserveHandled={() => setPendingReserveBagId(null)}
            onOpenLegal={setLegalModal}
          />
        )}
        {view === "browse" && (
          <PublicView
            user={user}
            pendingReserveBagId={pendingReserveBagId}
            onPendingReserveHandled={() => setPendingReserveBagId(null)}
            onOpenLegal={setLegalModal}
            compact
          />
        )}
        {view === "merchant" && (
          <Suspense fallback={<p className="page-sub">…</p>}>
            <MerchantView user={user} merchant={merchant} onMerchantChanged={() => refreshMerchant(user.id)} onOpenLegal={setLegalModal} />
          </Suspense>
        )}
        {view === "account" && <AccountView user={user} onOpenLegal={setLegalModal} onNavigate={setView} />}
        {view === "favorites" && <FavoritesView user={user} />}
        {view === "admin" && (
          <Suspense fallback={<p className="page-sub">…</p>}>
            <AdminView user={user} isAdmin={isAdmin} />
          </Suspense>
        )}

        {view === "public" && (
          <footer style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16, padding: "30px 0" }}>
            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13, opacity: 0.7 }}>
              <button className="btn secondary small" onClick={() => setLegalModal("mentions")}>
                Mentions légales
              </button>
              <button className="btn secondary small" onClick={() => setLegalModal("cguClients")}>
                CGU Clients
              </button>
              <button className="btn secondary small" onClick={() => setLegalModal("cguCommercants")}>
                CGU Commerçants
              </button>
              <button className="btn secondary small" onClick={() => setLegalModal("confidentialite")}>
                Confidentialité
              </button>
              <button className="btn secondary small" onClick={reopenCookieConsent}>
                Cookies
              </button>
            </div>
            <SocialLinks />
          </footer>
        )}
        {view !== "public" && (
          <footer style={{ display: "flex", justifyContent: "center", alignItems: "center", padding: "30px 0" }}>
            <SocialLinks />
          </footer>
        )}
      </div>

      <BottomNav view={view} onNavigate={setView} />

      {paymentResult && (
        <PaymentResult
          reservationId={paymentResult.reservationId}
          success={paymentResult.success}
          onClose={() => setPaymentResult(null)}
        />
      )}

      <CookieConsent onOpenLegal={setLegalModal} reaskSignal={cookieReaskSignal} />
      <InstallPrompt />

      {legalModal && (
        <Suspense fallback={null}>
        <LegalModal
          type={legalModal}
          onClose={() => {
            setLegalModal(null);
            // Nettoie ?legal=... de l'URL — sinon un rechargement (ou la réouverture
            // de la PWA) rouvrirait la modale automatiquement, et le bouton "retour"
            // du navigateur ne ramènerait jamais à la page précédente.
            const url = new URL(window.location.href);
            url.searchParams.delete("legal");
            window.history.replaceState({}, "", url);
          }}
        />
        </Suspense>
      )}
    </LangProvider>
  );
}
