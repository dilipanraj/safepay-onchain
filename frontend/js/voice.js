/**
 * Multilingual Web Speech API controller for SafePay Onchain.
 * Supports English (en), Hindi (hi), and Tamil (ta) with graceful fallback.
 */

const VOICE_MESSAGES = {
  en: {
    firstTimeRecipient: "Warning: This is a first-time recipient. Please verify the wallet address carefully.",
    highRisk: "High-risk transaction detected. Your payment will be placed in smart-contract escrow.",
    criticalRisk: "Critical risk detected. Trusted Guardian approval is required before funds can be released.",
    escrowLocked: "Your payment is temporarily locked in SafeEscrow for 90 seconds. You can cancel and reclaim anytime before expiry.",
    killSwitchActive: "Emergency payment freeze is active. Outgoing transfers are blocked onchain.",
    testAlert: "SafePay Onchain voice warnings are active in English.",
  },
  hi: {
    firstTimeRecipient: "चेतावनी: यह पहली बार प्राप्तकर्ता है। कृपया वॉलेट पते की ध्यान से जांच करें।",
    highRisk: "उच्च जोखिम वाला लेनदेन पाया गया है। आपका भुगतान स्मार्ट-कॉन्ट्रैक्ट एस्क्रो में सुरक्षित रखा जाएगा।",
    criticalRisk: "गंभीर जोखिम पाया गया है। धनराशि जारी करने से पहले ट्रस्टेड गार्जियन की स्वीकृति आवश्यक है।",
    escrowLocked: "आपका भुगतान 90 सेकंड के लिए एस्क्रो में लॉक है। समय समाप्त होने से पहले आप इसे रद्द कर सकते हैं।",
    killSwitchActive: "आपातकालीन भुगतान फ्रीज सक्रिय है। सभी आउटगोइंग ट्रांसफर रोक दिए गए हैं।",
    testAlert: "सेफपे ऑनचेन हिंदी वॉयस चेतावनी सक्रिय है।",
  },
  ta: {
    firstTimeRecipient: "எச்சரிக்கை: இது முதல் முறை பெறுநர். வாலட் முகவரியை கவனமாக சரிபார்க்கவும்.",
    highRisk: "அதிக ஆபத்துள்ள பரிவர்த்தனை கண்டறியப்பட்டது. உங்கள் பணம் எஸ்க்ரோ பாதுகாப்பில் வைக்கப்படும்.",
    criticalRisk: "மிக அதிக ஆபத்து கண்டறியப்பட்டது. நம்பகமான பாதுகாவலர் ஒப்புதல் தேவை.",
    escrowLocked: "உங்கள் கட்டணம் 90 வினாடிகளுக்கு எஸ்க்ரோவில் பூட்டப்பட்டுள்ளது. நேரம் முடிவதற்குள் ரத்து செய்யலாம்.",
    killSwitchActive: "அவசர கட்டண முடக்கம் செயலில் உள்ளது. வெளிச்செல்லும் பரிமாற்றங்கள் நிறுத்தப்பட்டுள்ளன.",
    testAlert: "சேஃப்பே ஆன்செயின் தமிழ் குரல் எச்சரிக்கை செயலில் உள்ளது.",
  },
};

const LANG_LOCALES = {
  en: ["en-IN", "en-US", "en-GB", "en"],
  hi: ["hi-IN", "hi"],
  ta: ["ta-IN", "ta"],
};

const LANG_DISPLAY_NAMES = {
  en: "English",
  hi: "हिन्दी (Hindi)",
  ta: "தமிழ் (Tamil)",
};

export class VoiceAlertController {
  constructor({ onNotify } = {}) {
    this.lang = localStorage.getItem("safepay_voice_lang") || "en";
    this.muted = localStorage.getItem("safepay_voice_muted") === "true";
    this.onNotify = typeof onNotify === "function" ? onNotify : () => {};
    this.voices = [];

    if ("speechSynthesis" in window) {
      this.loadVoices();
      window.speechSynthesis.onvoiceschanged = () => this.loadVoices();
    }
  }

  loadVoices() {
    if (!("speechSynthesis" in window)) return;
    this.voices = window.speechSynthesis.getVoices() || [];
  }

  setLanguage(lang) {
    if (!VOICE_MESSAGES[lang]) return;
    this.lang = lang;
    localStorage.setItem("safepay_voice_lang", lang);
    this.syncUI();
  }

  toggleMute() {
    this.muted = !this.muted;
    localStorage.setItem("safepay_voice_muted", String(this.muted));
    if (this.muted && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    this.syncUI();
    return this.muted;
  }

  getLanguageLabel() {
    return LANG_DISPLAY_NAMES[this.lang] || "English";
  }

  findBestVoice(lang) {
    if (!this.voices.length) this.loadVoices();
    const preferredLocales = LANG_LOCALES[lang] || ["en-US"];
    for (const locale of preferredLocales) {
      const exact = this.voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase());
      if (exact) return exact;
      const prefix = this.voices.find((v) =>
        v.lang.toLowerCase().startsWith(locale.split("-")[0].toLowerCase())
      );
      if (prefix) return prefix;
    }
    return null;
  }

  speakKey(messageKey) {
    const bundle = VOICE_MESSAGES[this.lang] || VOICE_MESSAGES.en;
    const text = bundle[messageKey] || VOICE_MESSAGES.en[messageKey] || messageKey;
    return this.speakText(text);
  }

  speakText(text) {
    if (!text) return false;

    if (this.muted) {
      this.onNotify(`Voice muted — Alert: ${text}`, "info");
      return false;
    }

    if (!("speechSynthesis" in window)) {
      this.onNotify(`Voice unavailable — ${text}`, "warning");
      return false;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const matchedVoice = this.findBestVoice(this.lang);

      if (matchedVoice) {
        utterance.voice = matchedVoice;
        utterance.lang = matchedVoice.lang;
      } else {
        utterance.lang = (LANG_LOCALES[this.lang] || ["en-US"])[0];
        this.onNotify(`${this.getLanguageLabel()} voice pack not installed; displaying alert: ${text}`, "info");
      }

      utterance.rate = 0.96;
      utterance.pitch = 1.0;
      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      this.onNotify(`Alert: ${text}`, "warning");
      return false;
    }
  }

  syncUI() {
    const langSelect = document.getElementById("voice-lang-select");
    const muteBtn = document.getElementById("btn-voice-mute");
    const statusIcon = document.getElementById("voice-status-icon");
    const dashLang = document.getElementById("dash-voice-lang");

    if (langSelect) langSelect.value = this.lang;
    if (dashLang) dashLang.textContent = this.getLanguageLabel();

    if (muteBtn) {
      muteBtn.title = this.muted ? "Unmute Voice Alerts" : "Mute Voice Alerts";
      muteBtn.innerHTML = `<i data-lucide="${this.muted ? "bell-off" : "bell-ring"}"></i>`;
    }

    if (statusIcon) {
      statusIcon.setAttribute("data-lucide", this.muted ? "volume-x" : "volume-2");
    }

    if (window.lucide) {
      window.lucide.createIcons();
    }
  }
}