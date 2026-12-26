// @ts-check — typage JS allégé (voir audit sécurité 2026-11-29, pas de TypeScript sur ce projet) : purement informatif pour l'éditeur, n'affecte ni le build Vite ni le comportement.
import { supabase } from "./supabase";

// Nom réel déployé dans le dashboard Supabase — à vérifier et corriger ici
// juste après le déploiement (même piège que les autres fonctions, voir
// RELIEF.md : le texte pré-rempli du dialogue "Create new function" écrase
// le nom tapé s'il n'est pas effacé avant).
const SUPPORT_CHAT_FUNCTION_NAME = "quick-processor";

// Couvert par la policy RLS "customers can read their own conversations"
// (schema-v51).
export async function getMyConversations(userId) {
  const { data, error } = await supabase
    .from("support_conversations")
    .select("id, created_at, support_messages(content, role, created_at)")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) throw error;
  return data;
}

export async function getConversationMessages(conversationId) {
  const { data, error } = await supabase
    .from("support_messages")
    .select("id, role, content, created_at")
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: true });
  if (error) throw error;
  return data;
}

// L'Edge Function fait tout l'écrit (message client + réponse bot) — voir
// supabase/functions/support-chat/index.ts et son commentaire sur pourquoi
// aucune insertion directe côté client n'est autorisée par RLS.
export async function sendSupportMessage(conversationId, message) {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${SUPPORT_CHAT_FUNCTION_NAME}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session?.access_token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ conversation_id: conversationId, message }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Erreur du service client.");
  return data; // { conversation_id, reply }
}
