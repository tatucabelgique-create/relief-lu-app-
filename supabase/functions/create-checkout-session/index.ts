// Crée une session Stripe Checkout pour une réservation déjà créée (en
// payment_status='pending' — voir reserve_bag() dans schema-app.sql/v2).
// Le stock est déjà décrémenté à ce stade ; si le paiement est annulé, le
// client appelle release_reservation() dès son retour (PaymentResult.jsx),
// et le webhook stripe-webhook fait de même sur checkout.session.expired en
// filet de sécurité. Secrets requis (Supabase Dashboard → Edge Functions → Secrets) :
// STRIPE_SECRET_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (ces deux
// derniers sont déjà fournis automatiquement par Supabase à chaque fonction).
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, { apiVersion: "2024-06-20" });
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

// Même logique que manage-payment-methods/index.ts (cartes enregistrées,
// schema-v52) — dupliquée plutôt que partagée, chaque Edge Function de ce
// projet est autonome (voir les en-têtes CORS, répétés pareil partout).
// Rattacher CE paiement au même Stripe Customer que l'écran "Cartes de
// paiement" est ce qui permet au client de réutiliser une carte déjà
// enregistrée (Stripe Checkout la propose automatiquement) et à ce
// paiement-ci d'enregistrer la sienne pour la prochaine fois
// (payment_intent_data.setup_future_usage plus bas).
async function getOrCreateCustomerId(userId: string, email: string | undefined): Promise<string> {
  const { data: profile } = await supabase.from("customer_profiles").select("stripe_customer_id").eq("id", userId).maybeSingle();
  if (profile?.stripe_customer_id) return profile.stripe_customer_id;

  const customer = await stripe.customers.create({ email, metadata: { relief_user_id: userId } });
  await supabase.from("customer_profiles").upsert({ id: userId, stripe_customer_id: customer.id });
  return customer.id;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization") ?? "";
    const token = authHeader.replace("Bearer ", "");
    const { data: userData } = await supabase.auth.getUser(token);
    const user = userData?.user;
    if (!user) {
      return new Response(JSON.stringify({ error: "Non authentifié." }), { status: 401, headers: corsHeaders });
    }

    const { reservation_id, return_base } = await req.json();

    const { data: reservation, error } = await supabase
      .from("reservations")
      .select("id, quantity, user_id, payment_status, bags(title, price_cents, merchant_id, merchants(stripe_account_id, commission_rate, waive_service_fee, stripe_fee_cents))")
      .eq("id", reservation_id)
      .single();

    if (error || !reservation) {
      return new Response(JSON.stringify({ error: "Réservation introuvable." }), { status: 404, headers: corsHeaders });
    }
    if (reservation.user_id !== user.id) {
      return new Response(JSON.stringify({ error: "Non autorisé." }), { status: 403, headers: corsHeaders });
    }
    if (reservation.payment_status !== "pending") {
      return new Response(JSON.stringify({ error: "Cette réservation a déjà été traitée." }), { status: 400, headers: corsHeaders });
    }

    // return_base inclut déjà le sous-dossier (ex. /relief-lu-app-/) — envoyé
    // par le client (voir payments.js), plus fiable que de le déduire du seul
    // header Origin côté serveur (qui ne contient jamais de chemin).
    const base = (return_base || "https://relief.lu/").replace(/\/+$/, "");

    // Mêmes taux que merchantStats.js/billing.js — à garder synchronisés.
    // SERVICE_FEE_CENTS côté acheteur couvre les frais Stripe séparément,
    // indépendamment de cette commission. Un commerçant avec un taux négocié
    // (merchants.commission_rate, v28) remplace ce défaut — NULL garde le
    // taux standard.
    const merchantRow = reservation.bags.merchants as {
      stripe_account_id: string | null;
      commission_rate: number | null;
      waive_service_fee: boolean | null;
      stripe_fee_cents: number | null;
    } | null;
    const COMMISSION_RATE = merchantRow?.commission_rate ?? 0.21;
    const VAT_RATE = 0.17;
    // Frais de service par sachet, intégrés directement dans le prix affiché
    // au client (voir src/lib/pricing.js, à garder synchronisé avec les
    // constantes/logique ci-dessous) — il n'y a plus de ligne "Frais de
    // service" séparée nulle part, ni dans l'app ni sur la page Stripe : un
    // seul prix, déjà majoré puis arrondi au centime supérieur se terminant
    // par 9 (prix "charme"), par sachet. Entièrement conservés par
    // relief.lu (jamais reversés au commerçant) — d'où leur ajout à
    // commissionTtcCents, qui alimente application_fee_amount plus bas.
    // Un commerçant avec waive_service_fee (merchants.waive_service_fee, v29)
    // n'a pas ce frais — généralement en échange d'une commission plus
    // élevée (merchants.commission_rate) négociée séparément.
    const SERVICE_FEE_CENTS = merchantRow?.waive_service_fee ? 0 : 50;
    const SERVICE_FEE_VAT_CENTS = Math.round(SERVICE_FEE_CENTS * VAT_RATE);
    const SERVICE_FEE_TOTAL_CENTS = SERVICE_FEE_CENTS + SERVICE_FEE_VAT_CENTS;

    function roundUpToNiceCents(cents: number) {
      const remainder = cents % 10;
      return remainder === 9 ? cents : cents + (9 - remainder);
    }

    // L'arrondi ,X9 est calculé par sachet (même prix unitaire que
    // l'affichage côté client) puis multiplié par la quantité pour obtenir
    // le total réellement facturé par Stripe (unit_amount * quantity).
    const unitDisplayCents = roundUpToNiceCents(reservation.bags.price_cents + SERVICE_FEE_TOTAL_CENTS);
    const unitMarkupCents = unitDisplayCents - reservation.bags.price_cents;

    const totalCents = reservation.bags.price_cents * reservation.quantity;
    const commissionHtCents = Math.round(totalCents * COMMISSION_RATE);
    // Contribution négociée séparément d'un commerçant aux frais Stripe
    // (merchants.stripe_fee_cents, v38 — ex. Boulangerie PAUL, 25 centimes),
    // en plus de sa commission — un forfait HT par TRANSACTION, pas par
    // sachet/quantité (contrairement à la commission et au frais de
    // service), puisque les frais Stripe eux-mêmes sont fixes par paiement
    // quel que soit le nombre de sachets dans le panier.
    const STRIPE_FEE_HT_CENTS = merchantRow?.stripe_fee_cents ?? 0;
    const STRIPE_FEE_VAT_CENTS = Math.round(STRIPE_FEE_HT_CENTS * VAT_RATE);

    // Tout ce qui dépasse le prix du commerçant (frais de service + TVA +
    // reste de l'arrondi charme) reste chez relief.lu, en plus de la
    // commission — le commerçant ne voit jamais ce supplément ni n'est
    // affecté par son montant exact. La contribution Stripe négociée
    // s'ajoute pareillement au prélèvement, jamais au prix affiché au client.
    const commissionTtcCents =
      commissionHtCents + Math.round(commissionHtCents * VAT_RATE) + unitMarkupCents * reservation.quantity + STRIPE_FEE_HT_CENTS + STRIPE_FEE_VAT_CENTS;

    // Bon de parrainage (schema-v48) : le plus ancien bon encore actif de ce
    // client, consommé de façon optimiste ici (restauré par
    // release_reservation() si le paiement n'aboutit pas — même logique que
    // la décrémentation de stock). Réduit uniquement la part relief.lu
    // (commissionTtcCents, plus bas) : le commerçant touche toujours
    // exactement price_cents * quantity, jamais affecté par un bon qui ne le
    // concerne pas. Appliqué côté Stripe via un coupon de session (montant
    // fixe, indépendant de la quantité) plutôt qu'en modifiant unitDisplayCents
    // — sinon un bon de 2,50€ sur 3 sachets exigerait de répartir des
    // centimes entre unités, avec des restes à gérer.
    let voucherId: string | null = null;
    let voucherAmountCents = 0;
    if (reservation.user_id) {
      const { data: voucherRow } = await supabase
        .from("vouchers")
        .select("id, amount_cents")
        .eq("user_id", reservation.user_id)
        .eq("status", "active")
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      if (voucherRow) {
        voucherId = voucherRow.id;
        voucherAmountCents = Math.min(voucherRow.amount_cents, unitDisplayCents * reservation.quantity);
      }
    }

    const merchant = merchantRow;
    // Destination charge : Stripe répartit le paiement au moment de la
    // transaction — la part du commerçant part directement sur son compte
    // connecté, la commission reste chez relief.lu. Si le commerçant n'a pas
    // encore terminé l'onboarding Stripe Connect (schema-v17), on retombe sur
    // l'ancien comportement (tout sur le compte relief.lu) plutôt que de
    // bloquer la vente — le reversement devra alors se faire manuellement.
    //
    // Vérifié en direct auprès de Stripe (charges_enabled) plutôt que via la
    // colonne stripe_payouts_enabled mise à jour par webhook : le routage des
    // événements account.updated pour les comptes créés via l'API v2 s'est
    // révélé peu fiable en pratique (voir schema-v17) — un appel direct évite
    // de dépendre de la bonne réception d'un webhook pour une information
    // aussi critique que "peut-on reverser sa part à ce commerçant".
    let canSplit = false;
    if (merchant?.stripe_account_id) {
      // try/catch dédié : un échec ici (réseau, compte invalide...) ne doit
      // jamais faire échouer le paiement lui-même — au pire, on retombe sur
      // l'ancien comportement (tout sur le compte relief.lu, reversement
      // manuel), jamais bloquer la vente.
      try {
        const account = await stripe.accounts.retrieve(merchant.stripe_account_id);
        canSplit = !!account.charges_enabled;
      } catch {
        canSplit = false;
      }
    }

    // Coupon ad-hoc plutôt qu'une réduction de unitDisplayCents : un montant
    // fixe au niveau de la session s'applique correctement quelle que soit
    // la quantité, sans recalcul de prix "charme" par unité.
    let discounts: { coupon: string }[] | undefined;
    if (voucherAmountCents > 0) {
      const coupon = await stripe.coupons.create({
        amount_off: voucherAmountCents,
        currency: "eur",
        duration: "once",
        name: "Bon de parrainage",
      });
      discounts = [{ coupon: coupon.id }];
    }

    // Même Stripe Customer que l'écran "Cartes de paiement"
    // (manage-payment-methods, schema-v52) — permet à Stripe Checkout de
    // proposer automatiquement une carte déjà enregistrée, et à ce paiement
    // d'enregistrer la sienne pour la prochaine fois (setup_future_usage
    // ci-dessous). Toujours créé/récupéré, même pour un client qui n'a
    // jamais ouvert cet écran — la 1re carte utilisée en caisse devient
    // justement la 1re carte enregistrée.
    const customerId = await getOrCreateCustomerId(reservation.user_id, user.email);

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer: customerId,
      // "card" couvre déjà Apple Pay / Google Pay (détectés automatiquement
      // par Stripe selon l'appareil du client) — "bancontact" ajoute le
      // moyen de paiement belge/luxembourgeois le plus courant après la carte.
      // "wero" volontairement absent : pas encore activable sur ce compte
      // Stripe (Dashboard) — le lister ici sans activation ferait échouer la
      // création de toute session de paiement, pas juste l'option Wero.
      payment_method_types: ["card", "bancontact"],
      line_items: [
        {
          price_data: {
            currency: "eur",
            product_data: { name: reservation.bags.title },
            unit_amount: unitDisplayCents,
          },
          quantity: reservation.quantity,
        },
      ],
      ...(discounts && { discounts }),
      metadata: { reservation_id: reservation.id },
      success_url: `${base}/app.html?paid=1&reservation=${reservation.id}`,
      cancel_url: `${base}/app.html?paid=0&reservation=${reservation.id}`,
      // Minimum autorisé par Stripe — le client libère déjà le stock tout de
      // suite en revenant sur ?paid=0 (voir PaymentResult.jsx) ; ceci n'est
      // qu'un filet de sécurité si l'onglet est fermé avant d'y revenir,
      // pour éviter de bloquer le sachet jusqu'à l'expiration par défaut (24h).
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
      payment_intent_data: {
        // Enregistre la carte utilisée (si ce n'est pas déjà une carte
        // enregistrée réutilisée) sur customerId, pour la prochaine fois —
        // compatible avec transfer_data/application_fee_amount ci-dessous,
        // Stripe documente explicitement cette combinaison pour les comptes
        // Connect en destination charges.
        setup_future_usage: "on_session",
        ...(canSplit && {
          // Réduit de voucherAmountCents : le bon vient de la part relief.lu,
          // jamais de celle du commerçant (transfer_data.destination reçoit
          // toujours total_chargé − application_fee_amount, donc le
          // commerçant touche exactement la même chose qu'un client sans bon
          // dès lors que les deux montants baissent du même écart).
          application_fee_amount: Math.max(0, commissionTtcCents - voucherAmountCents),
          transfer_data: { destination: merchant!.stripe_account_id! },
        }),
      },
    });

    await supabase
      .from("reservations")
      .update({ stripe_session_id: session.id, ...(voucherId && { voucher_id: voucherId }) })
      .eq("id", reservation.id);

    if (voucherId) {
      await supabase
        .from("vouchers")
        .update({ status: "redeemed", redeemed_at: new Date().toISOString(), redeemed_reservation_id: reservation.id })
        .eq("id", voucherId);
    }

    return new Response(JSON.stringify({ url: session.url }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : "Erreur inconnue." }), {
      status: 500,
      headers: corsHeaders,
    });
  }
});
