# Relief.lu — état du projet

Plateforme anti-gaspillage alimentaire pour le Luxembourg (façon Too Good To
Go), positionnement social/pouvoir d'achat — voir la mission dans
`index.html`. Fondateur : Antonio/Giovanni (`giovanni.ehp@gmail.com`).

## Règles de travail avec Claude (2026-12-13)

- **Ne rien exécuter/modifier côté Supabase (dashboard, SQL, Edge Functions,
  cron) sans l'accord explicite de Giovanni au préalable.** Il gère
  Supabase lui-même ; Claude propose les requêtes/correctifs, Giovanni les
  exécute et rapporte le résultat.
- **Les audits doivent être complets, pas partiels.** Un audit basé
  uniquement sur les symptômes visibles (ex. un code `401`) peut rater la
  vraie cause si elle est ailleurs — voir l'incident `check-low-demand-bags`
  ci-dessous : le vrai bug (code jamais déployé) était masqué derrière un
  faux-positif JWT qui semblait suffire à expliquer l'échec.
- Avant de déclarer une fonctionnalité "corrigée", vérifier de bout en bout
  avec une vraie donnée/un vrai appel, pas seulement un statut d'exécution
  (`succeeded` dans `cron.job_run_details` ne prouve pas qu'un appel HTTP a
  réussi — voir plus bas).

## Incident résolu — `check-low-demand-bags` n'a jamais tourné (2026-12-10/13)

Chronologie réelle, pour éviter de refaire les mêmes fausses pistes :
1. `401 UNAUTHORIZED_INVALID_JWT_FORMAT` observé dans les logs de la
   fonction (`smart-responder`) — en-tête `Authorization` du job pg_cron
   probablement corrompu (même symptôme que `send-daily-reminders`/
   `super-action`, voir plus bas).
2. Désactiver "Enforce JWT Verification" (Settings de la fonction) a fait
   disparaître le `401`, **mais le job ne faisait toujours rien d'utile**.
3. Vraie cause trouvée via le bouton **Test** du dashboard : la fonction
   répondait `{"message": "Hello Functions!"}` — le gabarit par défaut que
   Supabase met à la création d'une fonction, jamais remplacé par le vrai
   code de `check-low-demand-bags`. Autrement dit, cette fonction n'avait
   **jamais été réellement déployée** depuis sa création, malgré le fait
   qu'elle apparaisse comme "active" sur le dashboard et que pg_cron
   l'appelle sans erreur SQL.
4. Correctif : coller le vrai contenu de
   `supabase/functions/check-low-demand-bags/index.ts` dans `smart-responder`
   → Deploy. Testé ensuite via le bouton Test : `200 "disabled"` (flag
   `low_demand_alerts` actuellement désactivé — comportement normal, pas un
   bug).
- **Levier de diagnostic à retenir** : le bouton **Test** d'une Edge
  Function (Overview → Test, en haut à droite) permet de l'invoquer
  directement et de voir sa vraie réponse — plus rapide et plus fiable que
  d'attendre un passage cron ou de lire `net._http_response` (qui mélange
  les réponses de tout le projet, voir plus bas). **Attention : ce n'est pas
  un essai à blanc** — la fonction s'exécute réellement (un test sur
  `super-action` a par exemple envoyé 7 vraies notifications push).

## Résolu — `super-action` et `smart-responder` sécurisées par secret maison (2026-12-13)

Le JWT Supabase (clé anon collée dans l'en-tête `Authorization` du job
pg_cron) s'est révélé trop fragile à l'usage — corrompu au moins deux fois
en le re-collant dans le SQL Editor (`401 UNAUTHORIZED_INVALID_JWT_FORMAT`
persistant malgré plusieurs tentatives de correction). Remplacé par un
secret maison simple et court, plus robuste au copier-coller :

- Secret `CRON_SECRET` stocké dans **Supabase → Edge Functions → Secrets**
  (partagé entre les deux fonctions).
- Chaque fonction vérifie elle-même l'en-tête `x-cron-secret` au tout début
  du handler (`if (req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET")) return new Response("Unauthorized", { status: 401 });`),
  voir `supabase/functions/send-daily-reminders/index.ts` et
  `supabase/functions/check-low-demand-bags/index.ts`.
- Les jobs `send-daily-reminders` et `check-low-demand-bags` envoient cet
  en-tête au lieu d'un JWT (`cron.alter_job(..., command := ...)`,
  en-têtes via `jsonb_build_object('x-cron-secret', '<secret>')`).
- **"Enforce JWT Verification" doit rester décoché sur ces deux fonctions**
  — elles n'envoient plus de JWT du tout, la passerelle Supabase rejetterait
  l'appel avant même d'atteindre notre propre vérification si la case était
  recochée.
- Testé et vérifié de bout en bout sur les deux fonctions : `401` sans le
  secret, `200` avec, et le `command` du job cron relu en base pour
  confirmer l'absence de corruption.

## Stack réelle (remplace l'ancien HANDOFF.md, périmé)

- **Landing** (`index.html`) : HTML/CSS/JS vanilla, aucun build. Page
  d'atterrissage, capture d'emails (table `waitlist`), carte Leaflet,
  FAQ bot auto-hébergé (plus de Tawk.to).
- **App** (`app.html` + `src/`) : React 18 + Vite. Code-splitting (lazy
  routes), i18n FR/DE/EN maison (`src/lib/i18n.jsx`).
- **Backend** : Supabase — projet dédié (`ucxsqregeorfjakgomaj.supabase.co`),
  séparé de celui de Tatuca (autre projet du même fondateur).
- **Paiements** : Stripe Connect Express (`dashboard: "express"`,
  `country: "lu"`) — Stripe porte le KYC/AML, pas relief.lu. Mode **test**
  actuellement (`feature_flags.payments_live = false`), à basculer avant
  tout vrai paiement.
- **Déploiement web** : `git push origin main` → GitHub Actions
  (`.github/workflows/deploy.yml`) build (`npm run build`) et déploie sur
  GitHub Pages. **Automatique et fiable.**
- **Natif iOS/Android** : dossier `native/` (Capacitor), build cloud via
  `gh workflow run native-build.yml` — voir `native/README.md`, à jour.

## ⚠️ Ce qui n'est PAS automatisé : les Supabase Edge Functions

Contrairement au site, les Edge Functions (`supabase/functions/*`) ne se
déploient **jamais** via GitHub Actions. Chaque modification doit être
collée **manuellement** : Supabase Dashboard → Edge Functions → *(nom
affiché)* → Code → coller le contenu du fichier correspondant → Deploy.

**Piège connu** : le dialogue de création de fonction Supabase assigne un
nom aléatoire si le champ pré-rempli n'est pas effacé avant de taper le vrai
nom. Le nom du dossier local et le nom affiché sur le dashboard divergent
donc souvent. Correspondance connue (vérifiée) :

| Dossier local | Nom affiché sur Supabase |
|---|---|
| `toggle-daily-reminders` | `rapid-api` |
| `check-low-demand-bags` | `smart-responder` |
| `create-checkout-session` | `clever-handler` |
| `notify-new-merchant` | `bright-endpoint` |
| `refund-reservation` | `smart-task` |
| `stripe-webhook` | `smart-endpoint` |
| `send-daily-reminders` | `super-action` |
| `support-chat` | `quick-processor` |
| `manage-payment-methods` | `rapid-processor` |

Non identifiés : `clever-processor`, `super-service`. Pour retrouver un nom
avec certitude plutôt que deviner : si la fonction est appelée par un job
`pg_cron`, lancer `select command from cron.job where jobname = '...'` dans
le SQL Editor — l'URL dans `command` contient le vrai nom déployé.

## Jobs `pg_cron` (maintenance arrière-plan)

| Job | Planning | Rôle |
|---|---|---|
| `refresh-recurring-bags` | `*/15 * * * *` | republie les paniers récurrents |
| `expire-unsold-bags` | `*/15 * * * *` | expire les paniers passés l'heure de retrait |
| `check-low-demand-bags` | `*/30 * * * *` | alertes prix dynamique |
| `release-stale-pending-reservations` | chaque minute | libère le stock des réservations abandonnées (paiement jamais finalisé) |
| `send-daily-reminders` | `0 16 * * *` | notification "rappel quotidien" |

**Problème connu (en cours d'audit, 2026-12-10)** : ces jobs s'authentifient
auprès de leur fonction via un long JWT (clé anon) collé dans l'en-tête
`Authorization` de la commande `cron.schedule`/`cron.alter_job`. Ce JWT se
corrompt facilement en étant collé dans le SQL Editor, ce qui bloque l'appel
avec `401 UNAUTHORIZED_INVALID_JWT_FORMAT` — confirmé sur `send-daily-reminders`
et probable sur `check-low-demand-bags`. **Diagnostic fiable** : l'onglet
**Logs** de la fonction elle-même (pas `net._http_response`, qui mélange les
réponses de tout le projet). **Correctif qui a fonctionné** : désactiver
"Enforce JWT Verification" dans Settings de la fonction concernée — ces
jobs n'étant appelés que par pg_cron (jamais par un client) et leurs actions
étant idempotentes, retirer cette vérification ne présente pas de risque
réel. À vérifier/appliquer aux 4 autres jobs si le même symptôme est confirmé.

## Fichiers clés

- `src/App.jsx` — routage par état (`view === "public" | "browse" | "merchant" | ...`),
  **pas** de vrai routeur : changer d'onglet démonte/remonte le composant
  correspondant plutôt que de le garder persistant. Important pour tout état
  initialisé depuis `window.location.search` (voir le bug "ville figée"
  résolu le 2026-12-07/08 dans `PublicView.jsx`).
- `src/lib/i18n.jsx` — dictionnaire FR/DE/EN, pas de lib externe.
- `db/schema-vNN-*.sql` — migrations numérotées séquentiellement, exécutées
  à la main dans le SQL Editor (pas de migration automatique). v47 est la
  plus récente à ce jour.
- `scripts/generate-merchant-pages.mjs` — génère des pages statiques
  commerçant au build (nécessite les variables Supabase en env, absentes en
  local donc ignoré silencieusement hors CI).

## Historique court (voir mémoire Claude pour le détail complet)

- Multi-location merchants (`merchant_locations`) : construit puis
  **entièrement reverté** (schema-v47 drop la table) — Golden Bean reste
  sur le pattern `brand_slug` cosmétique à 2 comptes séparés.
- LastBite (marque séparée, autre pays) : scaffoldé puis **abandonné**,
  ne pas reprendre sans demande explicite.
- CLS sur la grille `#discover-results` d'`app.html` : investigation
  parquée, pas résolue, ne pas reprendre sans un vrai test A/B local
  contrôlé.
