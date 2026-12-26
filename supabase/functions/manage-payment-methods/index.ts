// Gère les cartes bancaires enregistrées (écran Profil "Cartes de
// paiement") : liste, ajout (via une session Stripe Checkout en mode
// "setup", aucune charge réelle), suppression. Un seul Stripe Customer par
// client relief.lu (customer_profiles.stripe_customer_id, schema-v52),
// réutilisé tel quel par create-checkout-session au moment du paiement —
// voir son commentaire sur payment_intent_data.setup_future_usage.
//
// Secrets requis (Supabase Dashboard → Edge Functions → Secrets) :
// STRIPE_SECRET_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (ces deux
// derniers déjà fournis automatiquement par Supabase à chaque fonction).
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, { apiVersion: "2024-06-20" });
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

// Crée le Stripe Customer au premier besoin (liste vide ou ajout d'une
// carte), jamais à l'inscription — un client qui ne touche jamais à cet
// écran n'a aucun objet Stripe créé pour rien.
async function getOrCreateCustomerId(userId: string, email: string | undefined): Promise<string> {
  const { data: profile } = await supabase.from("customer_profiles").select("stripe_customer_id").eq("id", userId).maybeSingle();
  if (profile?.stripe_customer_id) return profile.stripe_customer_id;

  const customer = await stripe.customers.create({ email, metadata: { relief_user_id: userId } });
  // upsert : certains clients n'ont pas encore de ligne customer_profiles
  // (créée normalement par claimReferral()/Détails du compte, mais pas
  // garanti pour un compte très ancien ou jamais encore ouvert sur Profil).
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

    const { action, return_base, payment_method_id } = await req.json();

    if (action === "list") {
      const { data: profile } = await supabase.from("customer_profiles").select("stripe_customer_id").eq("id", user.id).maybeSingle();
      if (!profile?.stripe_customer_id) {
        return new Response(JSON.stringify({ cards: [] }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const methods = await stripe.paymentMethods.list({ customer: profile.stripe_customer_id, type: "card" });
      const cards = methods.data.map((m) => ({
        id: m.id,
        brand: m.card?.brand ?? "card",
        last4: m.card?.last4 ?? "····",
        exp_month: m.card?.exp_month,
        exp_year: m.card?.exp_year,
      }));
      return new Response(JSON.stringify({ cards }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "create_setup_session") {
      const customerId = await getOrCreateCustomerId(user.id, user.email);
      const base = (return_base || "https://relief.lu/").replace(/\/+$/, "");
      const session = await stripe.checkout.sessions.create({
        mode: "setup",
        customer: customerId,
        payment_method_types: ["card"],
        success_url: `${base}/app.html?card_setup=1`,
        cancel_url: `${base}/app.html?card_setup=0`,
      });
      return new Response(JSON.stringify({ url: session.url }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    if (action === "delete") {
      if (!payment_method_id) {
        return new Response(JSON.stringify({ error: "Carte manquante." }), { status: 400, headers: corsHeaders });
      }
      const { data: profile } = await supabase.from("customer_profiles").select("stripe_customer_id").eq("id", user.id).maybeSingle();
      const method = await stripe.paymentMethods.retrieve(payment_method_id);
      // Empêche un client de détacher la carte d'un autre, en devinant/
      // rejouant un id — seule une carte attachée à SON PROPRE Customer peut
      // être supprimée par cet appel.
      if (!profile?.stripe_customer_id || method.customer !== profile.stripe_customer_id) {
        return new Response(JSON.stringify({ error: "Non autorisé." }), { status: 403, headers: corsHeaders });
      }
      await stripe.paymentMethods.detach(payment_method_id);
      return new Response(JSON.stringify({ ok: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ error: "Action inconnue." }), { status: 400, headers: corsHeaders });
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : "Erreur inconnue." }), {
      status: 500,
      headers: corsHeaders,
    });
  }
});
