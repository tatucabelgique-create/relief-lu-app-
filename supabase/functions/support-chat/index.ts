// Supabase Edge Function — "Service client" (écran Profil, façon TGTG).
// Reçoit un message du client, crée une conversation si besoin, appelle
// l'API Gemini (Google, offre gratuite) pour générer la réponse, enregistre
// les deux messages (client + bot) et renvoie la réponse. Toute l'écriture
// en base passe par ici (clé service_role) — jamais d'insertion directe
// côté client (voir schema-v51-support-chat.sql).
//
// Secret requis (Supabase Dashboard → Edge Functions → Secrets) :
// GEMINI_API_KEY (clé API Google AI Studio, gratuite — https://aistudio.google.com/apikey).
// SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY fournis automatiquement.
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY")!;

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

// Pas de nom de modèle figé en dur : les noms de modèles Gemini changent
// régulièrement (un "gemini-1.5-flash" codé en dur a fini en 404, "model
// not found", quelques mois après coup — déjà vu once). On demande à
// l'API elle-même la liste de ce qui est disponible pour CETTE clé, on
// choisit un modèle "flash" (rapide/économique, suffisant pour du support
// client) s'il y en a un, sinon le premier qui supporte generateContent, et
// on garde le résultat en mémoire pour la durée de vie de l'instance (pas
// un appel réseau en plus à chaque message).
let cachedModel: string | null = null;
async function getGeminiModel(): Promise<string> {
  if (cachedModel) return cachedModel;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${GEMINI_API_KEY}`);
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error?.message || "Impossible de lister les modèles Gemini disponibles.");
  }
  // "generateContent" seul ne suffit pas à garantir un modèle de chat texte
  // généraliste : certaines variantes spécialisées (text-to-speech, image,
  // embeddings, live…) le supportent aussi mais n'acceptent QUE leur propre
  // modalité de sortie (ex. gemini-2.5-flash-preview-tts refuse TEXT, ne
  // répond qu'en AUDIO — trouvé en test réel, erreur 400 explicite). On les
  // exclut explicitement plutôt que de se fier au seul nom "flash".
  const EXCLUDED_PATTERNS = ["tts", "image", "vision", "embedding", "aqa", "live", "audio"];
  const candidates = (data.models || []).filter(
    (m: { name: string; supportedGenerationMethods?: string[] }) =>
      m.supportedGenerationMethods?.includes("generateContent") && !EXCLUDED_PATTERNS.some((p) => m.name.toLowerCase().includes(p))
  );
  // Préférence par palier, du moins au plus susceptible d'être saturé sous
  // le niveau gratuit (constaté en test réel : "gemini-2.5-flash" tout court,
  // un des modèles stables les plus demandés, renvoyait systématiquement
  // 503 "high demand" — alors qu'un "flash-lite" stable a un quota gratuit
  // nettement plus large pour un usage de support client bien plus léger) :
  //   1. flash-lite stable (ni preview ni exp)
  //   2. flash stable
  //   3. n'importe quel flash-lite
  //   4. n'importe quel flash
  //   5. n'importe quel modèle stable
  //   6. ce qui reste
  const isPreviewOrExp = (name: string) => name.includes("preview") || name.includes("exp");
  const has = (name: string, part: string) => name.includes(part);
  const chosen = (
    candidates.find((m: { name: string }) => has(m.name, "flash-lite") && !isPreviewOrExp(m.name)) ||
    candidates.find((m: { name: string }) => has(m.name, "flash") && !isPreviewOrExp(m.name)) ||
    candidates.find((m: { name: string }) => has(m.name, "flash-lite")) ||
    candidates.find((m: { name: string }) => has(m.name, "flash")) ||
    candidates.find((m: { name: string }) => !isPreviewOrExp(m.name)) ||
    candidates[0]
  )?.name?.replace(/^models\//, "");
  if (!chosen) throw new Error("Aucun modèle Gemini ne supporte generateContent pour cette clé.");
  cachedModel = chosen;
  return chosen;
}

// Même contenu que l'accordéon FAQ existant (HelpFaqModal.jsx /
// i18n.jsx "faqBot.*") — le bot doit rester cohérent avec les réponses
// déjà publiées ailleurs dans l'app, pas inventer sa propre version du
// fonctionnement de relief.lu.
const SYSTEM_INSTRUCTION = `Tu es l'assistant du service client de relief.lu, une application luxembourgeoise qui permet d'acheter à prix réduit des invendus alimentaires ("paniers surprise") auprès de commerçants partenaires, pour lutter contre le gaspillage alimentaire.

Informations factuelles à utiliser pour répondre (ne pas en inventer d'autres) :
- Fonctionnement : le client parcourt les paniers disponibles autour de lui, réserve et paie en ligne dans l'app, puis récupère son panier en boutique sur le créneau indiqué.
- Paiement : entièrement en ligne au moment de la réservation (carte, et espèces pour certains commerçants qui l'acceptent). Rien à payer sur place sauf si paiement espèces choisi.
- Retrait : se présenter en boutique durant le créneau indiqué avec son code de retrait, que le commerçant valide.
- Annulation : possible jusqu'à 2h avant le début du créneau de retrait, remboursement intégral, directement depuis l'app. Passé ce délai, plus possible (le commerçant a déjà préparé le panier). Si c'est le commerçant qui annule, remboursement automatique.
- Devenir commerçant partenaire : depuis l'onglet "Commerçant" de l'app, inscription en quelques minutes.
- Parrainage : en invitant un ami via son lien personnel, un bon de 2,50€ est crédité automatiquement dès la première réservation payée de l'ami.

Réponds en français, de façon brève, chaleureuse et précise. Si la question sort de ce périmètre (rien à voir avec relief.lu) ou si tu n'as pas l'information, invite poliment à contacter contact@relief.lu plutôt que d'inventer une réponse.`;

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

    const { conversation_id, message } = await req.json();
    if (!message || !message.trim()) {
      return new Response(JSON.stringify({ error: "Message vide." }), { status: 400, headers: corsHeaders });
    }

    let conversationId = conversation_id;
    if (conversationId) {
      // Vérifie que la conversation appartient bien à l'appelant — le
      // service_role contourne RLS, cette vérification doit donc être faite
      // explicitement ici.
      const { data: conv } = await supabase.from("support_conversations").select("id, user_id").eq("id", conversationId).maybeSingle();
      if (!conv || conv.user_id !== user.id) {
        return new Response(JSON.stringify({ error: "Conversation introuvable." }), { status: 404, headers: corsHeaders });
      }
    } else {
      const { data: newConv, error: convError } = await supabase
        .from("support_conversations")
        .insert({ user_id: user.id })
        .select("id")
        .single();
      if (convError) throw convError;
      conversationId = newConv.id;
    }

    // Historique complet de la conversation, pour que le bot garde le
    // contexte d'un message à l'autre (pas juste une question isolée).
    const { data: history } = await supabase
      .from("support_messages")
      .select("role, content")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true });

    await supabase.from("support_messages").insert({ conversation_id: conversationId, role: "user", content: message });

    const contents = [
      ...(history ?? []).map((m: { role: string; content: string }) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      })),
      { role: "user", parts: [{ text: message }] },
    ];

    const geminiModel = await getGeminiModel();
    const geminiBody = JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
      contents,
    });
    const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent?key=${GEMINI_API_KEY}`;

    let geminiRes = await fetch(geminiUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: geminiBody });
    let geminiData = await geminiRes.json();
    // 503 "high demand" est explicitement décrit par Google comme temporaire
    // (voir le message d'erreur lui-même) — un seul réessai après une courte
    // pause absorbe la plupart des pics, sans faire attendre le client pour
    // rien en cas d'échec persistant (pas de boucle de réessais).
    if (!geminiRes.ok && geminiData?.error?.code === 503) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      geminiRes = await fetch(geminiUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: geminiBody });
      geminiData = await geminiRes.json();
    }
    if (!geminiRes.ok) {
      console.error("Gemini error", geminiData);
      return new Response(JSON.stringify({ error: "Le service client est momentanément indisponible." }), {
        status: 502,
        headers: corsHeaders,
      });
    }

    const reply =
      geminiData?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text).join("") ||
      "Désolé, je n'ai pas compris. Peux-tu reformuler ta question ?";

    await supabase.from("support_messages").insert({ conversation_id: conversationId, role: "assistant", content: reply });

    return new Response(JSON.stringify({ conversation_id: conversationId, reply }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err instanceof Error ? err.message : "Erreur inconnue." }), {
      status: 500,
      headers: corsHeaders,
    });
  }
});
