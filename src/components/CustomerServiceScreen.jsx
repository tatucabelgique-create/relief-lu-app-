import { useEffect, useState } from "react";
import { useI18n } from "../lib/i18n.jsx";
import { useBackClose } from "../lib/useBackClose";
import { getMyConversations } from "../lib/supportChat";
import SupportChatScreen from "./SupportChatScreen.jsx";

// "Service client" (façon TGTG, capture fournie le 2026-12-26) — remplace
// l'accordéon FAQ statique pour l'entrée Profil/Gestion de compte (l'onglet
// "Aide" de BottomNav garde HelpFaqModal, pas concerné par ce changement).
// Liste des conversations passées + bouton "Nouvelle conversation" ; ouvrir
// une conversation ou en démarrer une nouvelle bascule vers
// SupportChatScreen.jsx (le vrai fil de discussion).
export default function CustomerServiceScreen({ user, onBack }) {
  const { lang, t } = useI18n();
  const requestBack = useBackClose(onBack);
  const [conversations, setConversations] = useState(null);
  const [openConversationId, setOpenConversationId] = useState(null);
  const [startingNew, setStartingNew] = useState(false);

  async function refresh() {
    setConversations(await getMyConversations(user.id));
  }

  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  if (openConversationId || startingNew) {
    return (
      <SupportChatScreen
        user={user}
        conversationId={openConversationId}
        onBack={() => {
          setOpenConversationId(null);
          setStartingNew(false);
          refresh();
        }}
      />
    );
  }

  return (
    <div className="merchant-profile">
      <div className="merchant-profile-header">
        <span style={{ width: 38 }} />
        <b>{t("account.customerServiceTitle")}</b>
        <button className="icon-circle" onClick={requestBack} aria-label="close">
          ✕
        </button>
      </div>
      <div className="bag-detail-body" style={{ paddingTop: 74, paddingBottom: 100 }}>
        {conversations === null ? (
          <p className="page-sub">{t("public.loading")}</p>
        ) : !conversations.length ? (
          <p className="page-sub">{t("account.customerServiceEmpty")}</p>
        ) : (
          conversations.map((c) => {
            const msgs = c.support_messages || [];
            const last = msgs[msgs.length - 1];
            return (
              <button key={c.id} className="profile-row" onClick={() => setOpenConversationId(c.id)}>
                <div style={{ display: "flex", gap: 12, alignItems: "flex-start", width: "100%" }}>
                  <span
                    style={{
                      width: 40,
                      height: 40,
                      borderRadius: "100%",
                      background: "rgba(127,168,140,0.18)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 18,
                      flexShrink: 0,
                    }}
                  >
                    🤖
                  </span>
                  <span style={{ flex: 1, textAlign: "left" }}>
                    <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                      <b>
                        {t("account.conversationStarted")} {new Date(c.created_at).toLocaleDateString(lang, { day: "numeric", month: "short" })}{" "}
                        {t("account.conversationAt")} {new Date(c.created_at).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })}
                      </b>
                      <span className="page-sub" style={{ margin: 0, whiteSpace: "nowrap" }}>
                        {new Date(c.created_at).toLocaleDateString(lang)}
                      </span>
                    </span>
                    {last && (
                      <span className="page-sub" style={{ display: "block", margin: "2px 0 0" }}>
                        {last.content}
                      </span>
                    )}
                  </span>
                </div>
              </button>
            );
          })
        )}
      </div>
      <button className="btn" style={{ position: "fixed", left: 20, right: 20, bottom: 20 }} onClick={() => setStartingNew(true)}>
        {t("account.newConversation")}
      </button>
    </div>
  );
}
