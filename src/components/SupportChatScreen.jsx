import { useEffect, useRef, useState } from "react";
import { useI18n } from "../lib/i18n.jsx";
import { useBackClose } from "../lib/useBackClose";
import { getConversationMessages, sendSupportMessage } from "../lib/supportChat";

const BOT_AVATAR_STYLE = {
  width: 28,
  height: 28,
  borderRadius: "100%",
  background: "rgba(127,168,140,0.18)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  fontSize: 14,
  flexShrink: 0,
};

// Fil de discussion d'une conversation "Service client" — nouvelle (pas de
// conversationId) ou reprise d'une conversation passée (liste dans
// CustomerServiceScreen.jsx). Les réponses viennent de l'Edge Function
// support-chat (API Gemini), voir lib/supportChat.js.
//
// Une conversation TOUTE neuve (aucun message en base) affiche d'abord un
// message d'accueil écrit en dur (pas un appel API — juste un "bonjour",
// inutile de payer/attendre Gemini pour ça) découpé en plusieurs bulles,
// façon TGTG (capture fournie le 2026-12-26), plus 2 suggestions de sujet
// cliquables — taper dessus envoie directement ce texte comme 1er message
// réel (API). Dès qu'un vrai message existe, l'écran repasse en simple
// liste de bulles classique.
export default function SupportChatScreen({ user, conversationId: initialConversationId, onBack }) {
  const { lang, t } = useI18n();
  const requestBack = useBackClose(onBack);
  const [conversationId, setConversationId] = useState(initialConversationId || null);
  const [messages, setMessages] = useState(initialConversationId ? null : []);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const bottomRef = useRef(null);
  const startedAtRef = useRef(new Date());

  useEffect(() => {
    if (conversationId) getConversationMessages(conversationId).then(setMessages);
  }, [conversationId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages]);

  async function handleSend(overrideText) {
    const text = (overrideText ?? input).trim();
    if (!text || sending) return;
    setSending(true);
    setError("");
    setInput("");
    setMessages((m) => [...(m || []), { id: "pending", role: "user", content: text }]);
    try {
      const data = await sendSupportMessage(conversationId, text);
      setConversationId(data.conversation_id);
      setMessages((m) => [
        ...(m || []).filter((msg) => msg.id !== "pending"),
        { id: `u-${Date.now()}`, role: "user", content: text },
        { id: `a-${Date.now()}`, role: "assistant", content: data.reply },
      ]);
    } catch (err) {
      setError(err.message);
    }
    setSending(false);
  }

  const timeLabel = startedAtRef.current.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
  const isBrandNew = messages !== null && messages.length === 0;

  return (
    <div className="merchant-profile">
      <div className="merchant-profile-header">
        <span style={{ width: 38 }} />
        <b>{t("account.customerServiceTitle")}</b>
        <button className="icon-circle" onClick={requestBack} aria-label="close">
          ✕
        </button>
      </div>
      <div className="bag-detail-body" style={{ paddingTop: 74, paddingBottom: 110, display: "flex", flexDirection: "column", gap: 8 }}>
        {messages === null ? (
          <p className="page-sub">{t("public.loading")}</p>
        ) : isBrandNew ? (
          <>
            <p className="page-sub" style={{ textAlign: "center", margin: "0 0 8px" }}>
              {timeLabel}
            </p>
            <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
              <span style={BOT_AVATAR_STYLE}>🤖</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <span className="page-sub" style={{ margin: "0 0 2px" }}>
                  {t("account.botName")}
                </span>
                {[t("account.chatWelcome1"), t("account.chatWelcome2"), t("account.chatWelcome3")].map((line, i) => (
                  <div key={i} style={{ background: "var(--navy-3)", color: "var(--paper)", padding: "10px 14px", borderRadius: 14, fontSize: 14, maxWidth: 260 }}>
                    {line}
                  </div>
                ))}
              </div>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10, alignItems: "flex-end" }}>
              <button
                className="btn secondary"
                style={{ borderRadius: 100, textAlign: "left", width: "auto" }}
                onClick={() => handleSend(t("account.chatQuickReservation"))}
              >
                {t("account.chatQuickReservation")}
              </button>
              <button
                className="btn secondary"
                style={{ borderRadius: 100, textAlign: "left", width: "auto" }}
                onClick={() => handleSend(t("account.chatQuickOther"))}
              >
                {t("account.chatQuickOther")}
              </button>
            </div>
          </>
        ) : (
          messages.map((m, i) => {
            const isBot = m.role === "assistant";
            const isFirstOfBotGroup = isBot && messages[i - 1]?.role !== "assistant";
            return (
              <div key={m.id} style={{ display: "flex", gap: 8, alignItems: "flex-end", alignSelf: isBot ? "flex-start" : "flex-end" }}>
                {isBot && <span style={{ ...BOT_AVATAR_STYLE, visibility: isFirstOfBotGroup ? "visible" : "hidden" }}>🤖</span>}
                <div
                  style={{
                    maxWidth: 260,
                    background: isBot ? "var(--navy-3)" : "var(--honey)",
                    color: isBot ? "var(--paper)" : "var(--navy)",
                    padding: "10px 14px",
                    borderRadius: 14,
                    fontSize: 14,
                  }}
                >
                  {m.content}
                </div>
              </div>
            );
          })
        )}
        {error && <p className="error-msg">{error}</p>}
        <div ref={bottomRef} />
      </div>
      <div
        style={{
          position: "fixed",
          left: 0,
          right: 0,
          bottom: 0,
          padding: 14,
          background: "var(--navy)",
          borderTop: "1px solid rgba(239,230,211,0.1)",
          display: "flex",
          gap: 8,
        }}
      >
        <input
          className="inline-edit-input"
          style={{ flex: 1, border: "1px solid rgba(239,230,211,0.22)", borderRadius: 100, padding: "10px 16px" }}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && handleSend()}
          placeholder={t("account.chatPlaceholder")}
          disabled={sending}
        />
        <button className="btn" style={{ borderRadius: 100 }} onClick={() => handleSend()} disabled={sending || !input.trim()}>
          {t("account.chatSend")}
        </button>
      </div>
    </div>
  );
}
