/**
 * Multilingual Web Speech API controller for SafePay Onchain.
 * Speaks clear warnings aloud in English, Hindi, and Tamil.
 */

const VOICE_MESSAGES = {
  en: {
    firstTimeRecipient: "Warning: You are paying this person for the first time. Please check their name and wallet address carefully.",
    highRisk: "High risk warning: This payment will wait in Escrow for 90 seconds so you can cancel if anything looks wrong.",
    criticalRisk: "Critical risk warning: Trusted Guardian approval from your family member is required before this money can be sent.",
    escrowLocked: "Your payment is safely held in Escrow for 90 seconds. Tap Cancel and Get Money Back anytime before the timer ends.",
    killSwitchActive: "Emergency payment freeze is turned on. All outgoing payments are blocked.",
    testAlert: "SafePay voice help is active in English. We will warn you before any risky payment.",
  },
  hi: {
    firstTimeRecipient: "चेतावनी: आप इस व्यक्ति को पहली बार पैसे भेज रहे हैं। कृपया नाम और वॉलेट पता ध्यान से जांचें।",
    highRisk: "उच्च जोखिम चेतावनी: आपका भुगतान 90 सेकंड के लिए एस्क्रो सुरक्षा में रहेगा, आप इसे कभी भी रद्द कर सकते हैं।",
    criticalRisk: "गंभीर जोखिम चेतावनी: इस भुगतान के लिए आपके परिवार के ट्रस्टेड गार्जियन की स्वीकृति आवश्यक है।",
    escrowLocked: "आपका भुगतान 90 सेकंड के लिए सुरक्षित रखा गया है। समय समाप्त होने से पहले आप पैसे वापस ले सकते हैं।",
    killSwitchActive: "आपातकालीन भुगतान फ्रीज चालू है। सभी आउटगोइंग भुगतान रोक दिए गए हैं।",
    testAlert: "सेफपे हिंदी वॉयस सहायता सक्रिय है। जोखिम भरे भुगतान से पहले हम आपको चेतावनी देंगे।",
  },
  ta: {
    firstTimeRecipient: "எச்சரிக்கை: இந்த நபருக்கு நீங்கள் முதல் முறையாக பணம் அனுப்புகிறீர்கள். பெயர் மற்றும் வாலட் முகவரியை சரிபார்க்கவும்.",
    highRisk: "அதிக ஆபத்து எச்சரிக்கை: உங்கள் பணம் 90 வினாடிகள் எஸ்க்ரோ பாதுகாப்பில் இருக்கும். தேவைப்பட்டால் ரத்து செய்யலாம்.",
    criticalRisk: "மிக அதிக ஆபத்து எச்சரிக்கை: இந்த பரிவர்த்தனைக்கு நம்பகமான பாதுகாவலர் ஒப்புதல் தேவை.",
    escrowLocked: "உங்கள் கட்டணம் 90 வினாடிகளுக்கு பாதுகாப்பாக வைக்கப்பட்டுள்ளது. நேரம் முடிவதற்குள் பணத்தை திரும்பப் பெறலாம்.",
    killSwitchActive: "அவசர கட்டண முடக்கம் செயலில் உள்ளது. அனைத்து பரிமாற்றங்களும் நிறுத்தப்பட்டுள்ளன.",
    testAlert: "சேஃப்பே தமிழ் குரல் உதவி செயலில் உள்ளது. ஆபத்தான பரிவர்த்தனைக்கு முன் நாங்கள் எச்சரிப்போம்.",
  },
};

const LANG_LOCALES = {
  en: ["en-IN", "en-US", "en-GB", "en"],
  hi: ["hi-IN", "hi"],
  ta: ["ta-IN", "ta"],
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

  findBestVoice(lang) {
    if (!this.voices.length) this.loadVoices();
    const locales = LANG_LOCALES[lang] || ["en-US"];
    for (const locale of locales) {
      const exact = this.voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase());
      if (exact) return exact;
      const prefix = this.voices.find((v) =>
        v.lang.toLowerCase().startsWith(locale.split("-")[0].toLowerCase())
      );
      if (prefix) return prefix;
    }
    return null;
  }

  speakKey(key) {
    const bundle = VOICE_MESSAGES[this.lang] || VOICE_MESSAGES.en;
    const text = bundle[key] || VOICE_MESSAGES.en[key] || key;
    return this.speakText(text);
  }

  speakText(text) {
    if (!text) return false;
    if (this.muted) {
      this.onNotify(`Voice muted — ${text}`);
      return false;
    }
    if (!("speechSynthesis" in window)) {
      this.onNotify(text);
      return false;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      const voice = this.findBestVoice(this.lang);
      if (voice) {
        utterance.voice = voice;
        utterance.lang = voice.lang;
      } else {
        utterance.lang = (LANG_LOCALES[this.lang] || ["en-US"])[0];
        this.onNotify(text);
      }
      utterance.rate = 0.92; // Slightly slower, clearer pace for elders
      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      this.onNotify(text);
      return false;
    }
  }

  syncUI() {
    const headerSelect = document.getElementById("voice-lang-select");
    const profileSelect = document.getElementById("profile-lang-select");
    const muteBtn = document.getElementById("btn-voice-mute");

    if (headerSelect) headerSelect.value = this.lang;
    if (profileSelect) profileSelect.value = this.lang;
    if (muteBtn) {
      muteBtn.title = this.muted ? "Unmute Voice Alerts" : "Mute Voice Alerts";
      muteBtn.innerHTML = `<i data-lucide="${this.muted ? "bell-off" : "bell-ring"}"></i>`;
    }
    if (window.lucide) window.lucide.createIcons();
  }
}