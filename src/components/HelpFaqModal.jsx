import { useI18n } from "../lib/i18n.jsx";

const QUESTION_KEYS = ["faqBot.q1", "faqBot.q2", "faqBot.q3", "faqBot.q4", "faqBot.q5"];

export default function HelpFaqModal({ onClose }) {
  const { t } = useI18n();

  return (
    <div className="overlay overlay-above-sheet open" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" style={{ maxWidth: 420, maxHeight: "80vh", overflowY: "auto" }}>
        <button className="close" onClick={onClose}>
          ✕
        </button>
        <h2>{t("faqBot.title")}</h2>
        <div className="help-faq">
          {QUESTION_KEYS.map((qKey, i) => {
            const aKey = `faqBot.a${i + 1}`;
            return (
              <details key={qKey}>
                <summary>{t(qKey)}</summary>
                <p className="desc">{t(aKey)}</p>
              </details>
            );
          })}
          <p className="desc help-faq-fallback">
            {t("faqBot.fallback")} <a href="mailto:contact@relief.lu">contact@relief.lu</a>
          </p>
        </div>
      </div>
    </div>
  );
}
