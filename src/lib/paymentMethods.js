// @ts-check
import { supabase } from "./supabase";

// Nom réel de la fonction déployée dans le dashboard Supabase — à vérifier/
// corriger après le 1er déploiement (voir RELIEF.md, et le piège de nommage
// déjà rencontré sur clever-handler/quick-processor cette session).
const MANAGE_PAYMENT_METHODS_FUNCTION_NAME = "rapid-processor";

async function callManagePaymentMethods(body) {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${MANAGE_PAYMENT_METHODS_FUNCTION_NAME}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session?.access_token}`,
      apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
    },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "Erreur.");
  return data;
}

export async function listPaymentMethods() {
  const { cards } = await callManagePaymentMethods({ action: "list" });
  return cards;
}

export async function createCardSetupSession() {
  const { url } = await callManagePaymentMethods({
    action: "create_setup_session",
    return_base: window.location.origin + import.meta.env.BASE_URL,
  });
  return url;
}

export async function deletePaymentMethod(paymentMethodId) {
  await callManagePaymentMethods({ action: "delete", payment_method_id: paymentMethodId });
}
