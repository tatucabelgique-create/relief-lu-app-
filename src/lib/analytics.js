// Google Analytics + Meta Pixel + Microsoft Clarity — chargés uniquement
// après consentement explicite (voir CookieConsent.jsx), jamais avant.
const GA_MEASUREMENT_ID = "G-3XMT3ZQVZS";
const FB_PIXEL_ID = "2807394679624372";
const CLARITY_PROJECT_ID = "zktzny9dse";

export function loadAnalytics() {
  if (window.__analyticsLoaded) return;
  window.__analyticsLoaded = true;

  const gaScript = document.createElement("script");
  gaScript.async = true;
  gaScript.src = `https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`;
  document.head.appendChild(gaScript);
  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }
  window.gtag = gtag;
  gtag("js", new Date());
  gtag("config", GA_MEASUREMENT_ID);

  (function (f, b, e, v, n, t, s) {
    if (f.fbq) return;
    n = f.fbq = function () {
      n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
    };
    if (!f._fbq) f._fbq = n;
    n.push = n;
    n.loaded = true;
    n.version = "2.0";
    n.queue = [];
    t = b.createElement(e);
    t.async = true;
    t.src = v;
    s = b.getElementsByTagName(e)[0];
    s.parentNode.insertBefore(t, s);
  })(window, document, "script", "https://connect.facebook.net/en_US/fbevents.js");
  window.fbq("init", FB_PIXEL_ID);
  window.fbq("track", "PageView");

  // Enregistrement de session + heatmaps — pour voir où les visiteurs
  // décrochent réellement plutôt que de deviner par comparaison avec TGTG.
  (function (c, l, a, r, i, t, y) {
    c[a] = c[a] || function () { (c[a].q = c[a].q || []).push(arguments); };
    t = l.createElement(r);
    t.async = 1;
    t.src = "https://www.clarity.ms/tag/" + i;
    y = l.getElementsByTagName(r)[0];
    y.parentNode.insertBefore(t, y);
  })(window, document, "clarity", "script", CLARITY_PROJECT_ID);
}

// Ne fait rien si l'utilisateur a refusé les cookies marketing (fbq/gtag
// jamais chargés dans ce cas, voir loadAnalytics ci-dessus) — sans cette
// garde, appeler window.fbq directement plante avec "fbq is not a function".
export function trackEvent(name, params) {
  if (window.fbq) window.fbq("track", name, params);
  if (window.gtag) window.gtag("event", name, params);
}
