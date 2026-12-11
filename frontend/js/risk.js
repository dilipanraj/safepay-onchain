/**
 * Pre-transaction safety & AI risk analysis controller for SafePay Onchain.
 */

const RISK_STYLES = {
  LOW: { tagClass: "risk-low", barColor: "var(--safe-green)" },
  MEDIUM: { tagClass: "risk-medium", barColor: "var(--warn-amber)" },
  HIGH: { tagClass: "risk-high", barColor: "var(--danger-red)" },
  CRITICAL: { tagClass: "risk-critical", barColor: "var(--danger-red)" },
};

export function isValidEthereumAddress(address) {
  if (!address || typeof address !== "string") return false;
  const trimmed = address.trim();
  if (window.ethers && typeof window.ethers.isAddress === "function") {
    return window.ethers.isAddress(trimmed);
  }
  return /^0x[a-fA-F0-9]{40}$/.test(trimmed);
}

function evaluateLocalFallbackRisk({ senderAddress, recipientAddress, amount, recipientName, knownRecipients = [] }) {
  const numericAmount = Number(amount) || 0;
  const normalizedRecipient = recipientAddress.trim().toLowerCase();
  const isZeroAddress = normalizedRecipient === "0x0000000000000000000000000000000000000000";
  const isSelfTransfer = senderAddress && normalizedRecipient === senderAddress.trim().toLowerCase();
  const isFirstTime = !knownRecipients.some((addr) => addr.toLowerCase() === normalizedRecipient);

  let score = 10;
  const reasons = [];
  const warnings = [];

  if (isZeroAddress) {
    score = 98;
    reasons.push("This is a burn/zero wallet address (0x000...000).");
    warnings.push("Money sent to this address cannot be recovered by anyone.");
  }

  if (isSelfTransfer) {
    score += 20;
    reasons.push("You entered your own wallet address as the recipient.");
  }

  if (isFirstTime) {
    score += 30;
    reasons.push("You have never paid this wallet address before.");
    warnings.push("First-time recipient: confirm the person's name and address before paying.");
  } else {
    reasons.push("Trusted contact: you have safely paid this wallet before.");
  }

  if (numericAmount >= 1000) {
    score += 45;
    reasons.push(`Very large amount (${numericAmount} MockUSDC) requires extra protection.`);
    warnings.push("Trusted Guardian approval from a family member is required.");
  } else if (numericAmount >= 250) {
    score += 28;
    reasons.push(`Higher-than-usual amount (${numericAmount} MockUSDC) will use the 90-second Escrow hold.`);
  }

  if (!recipientName || recipientName.trim().length < 2) {
    score += 10;
    reasons.push("Recipient name is very short.");
  }

  score = Math.min(100, Math.max(0, score));

  let risk_level = "LOW";
  let recommended_action = "PROCEED";
  let requires_escrow = false;
  let requires_guardian = false;

  if (score >= 80) {
    risk_level = "CRITICAL";
    recommended_action = "GUARDIAN_APPROVAL";
    requires_escrow = true;
    requires_guardian = true;
  } else if (score >= 55) {
    risk_level = "HIGH";
    recommended_action = "ESCROW";
    requires_escrow = true;
  } else if (score >= 30) {
    risk_level = "MEDIUM";
    recommended_action = "ESCROW";
    requires_escrow = true;
  }

  return {
    risk_score: score,
    risk_level,
    reasons,
    warnings,
    requires_escrow,
    requires_guardian,
    recommended_action,
    is_first_time: isFirstTime,
    unusual_amount: numericAmount >= 250,
    address_valid: true,
  };
}

export class RiskAnalysisController {
  constructor({ apiClient, voiceController, getSenderAddress, getKnownRecipients, isDemoMode = () => false }) {
    this.apiClient = apiClient;
    this.voice = voiceController;
    this.getSenderAddress = getSenderAddress;
    this.getKnownRecipients = getKnownRecipients || (() => []);
    this.isDemoMode = isDemoMode;
    this.latestAnalysis = null;
    this.latestPayload = null;
  }

  async analyzePayment({ recipientAddress, recipientName, amount, note }) {
    const cleanRecipient = recipientAddress.trim();
    if (!isValidEthereumAddress(cleanRecipient)) {
      throw new Error("Please enter a valid 42-character wallet address starting with 0x.");
    }

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      throw new Error("Please enter an amount greater than 0.");
    }

    const senderAddress = this.getSenderAddress() || "0x0000000000000000000000000000000000000001";
    const knownRecipients = this.getKnownRecipients();
    const isFirstTime = !knownRecipients.some(
      (addr) => addr.toLowerCase() === cleanRecipient.toLowerCase()
    );

    const requestBody = {
      sender_wallet: senderAddress,
      recipient_wallet: cleanRecipient,
      amount: numericAmount,
      recipient_first_time: isFirstTime,
      previous_transaction_count: isFirstTime ? 0 : 1,
      recipient_name: recipientName.trim(),
      address_verified: true,
      note: (note || "").trim(),
    };

    let result;
    try {
      if (this.isDemoMode()) {
        result = evaluateLocalFallbackRisk({ senderAddress, recipientAddress: cleanRecipient,
          amount: numericAmount, recipientName, knownRecipients });
      } else if (this.apiClient && typeof this.apiClient.analyzeRisk === "function") {
        result = await this.apiClient.analyzeRisk(requestBody);
      } else {
        result = evaluateLocalFallbackRisk({
          senderAddress,
          recipientAddress: cleanRecipient,
          amount: numericAmount,
          recipientName,
          knownRecipients,
        });
      }
    } catch (error) {
      if (!this.isDemoMode()) {
        this.latestAnalysis = null;
        this.latestPayload = null;
        document.getElementById("risk-results")?.classList.add("hidden");
        document.getElementById("risk-placeholder")?.classList.remove("hidden");
        throw new Error(`Risk service unavailable: ${error?.message || "check backend connection"}`);
      }
      result = evaluateLocalFallbackRisk({ senderAddress, recipientAddress: cleanRecipient,
        amount: numericAmount, recipientName, knownRecipients });
    }

    this.latestPayload = requestBody;
    this.latestAnalysis = {
      ...result,
      is_first_time: result.is_first_time ?? isFirstTime,
      unusual_amount: result.unusual_amount ?? numericAmount >= 250,
      address_valid: true,
    };

    this.renderResult(this.latestAnalysis);
    this.triggerVoiceForRisk(this.latestAnalysis);
    return this.latestAnalysis;
  }

  renderResult(analysis) {
    const placeholder = document.getElementById("risk-placeholder");
    const resultsBox = document.getElementById("risk-results");
    const badge = document.getElementById("risk-level-badge");
    const scoreNum = document.getElementById("risk-score-num");
    const scoreBar = document.getElementById("risk-score-bar");
    const actionEl = document.getElementById("risk-recommended-action");
    const firstTimeEl = document.getElementById("flag-first-time-val");
    const amountEl = document.getElementById("flag-amount-val");
    const addressEl = document.getElementById("flag-address-val");
    const reasonsList = document.getElementById("risk-reasons-list");
    const warningsList = document.getElementById("risk-warnings-list");
    const routeText = document.getElementById("payment-route-text");
    const continueLabel = document.getElementById("continue-payment-label");
    const continueBtn = document.getElementById("btn-continue-payment");

    if (!resultsBox) return;

    placeholder?.classList.add("hidden");
    resultsBox.classList.remove("hidden");

    const level = (analysis.risk_level || "LOW").toUpperCase();
    const style = RISK_STYLES[level] || RISK_STYLES.LOW;
    const score = Math.min(100, Math.max(0, Number(analysis.risk_score) || 0));

    if (badge) {
      badge.className = `risk-tag ${style.tagClass}`;
      badge.textContent = `${level} RISK`;
    }

    if (scoreNum) scoreNum.textContent = String(score);
    if (scoreBar) {
      scoreBar.style.width = `${score}%`;
      scoreBar.style.background = style.barColor;
    }

    if (actionEl) actionEl.textContent = analysis.recommended_action || "PROCEED";
    if (firstTimeEl) firstTimeEl.textContent = analysis.is_first_time ? "New Person" : "Known";
    if (amountEl) amountEl.textContent = analysis.unusual_amount ? "Large Amount" : "Normal";
    if (addressEl) addressEl.textContent = analysis.address_valid ? "Valid" : "Invalid";

    if (reasonsList) {
      reasonsList.innerHTML = (analysis.reasons || []).map((r) => `<li>${this.escapeHtml(r)}</li>`).join("");
    }
    if (warningsList) {
      warningsList.innerHTML = (analysis.warnings || []).map((w) => `<li>${this.escapeHtml(w)}</li>`).join("");
    }

    if (analysis.recommended_action === "BLOCK") {
      if (routeText) routeText.textContent = "Blocked for your safety: this wallet address cannot receive funds.";
      if (continueBtn) continueBtn.disabled = true;
      if (continueLabel) continueLabel.textContent = "Payment Blocked";
    } else if (analysis.requires_guardian) {
      if (routeText) routeText.textContent = "Critical safety hold: Money locks in Escrow (90s) AND needs your Trusted Guardian's approval.";
      if (continueBtn) continueBtn.disabled = false;
      if (continueLabel) continueLabel.textContent = "Hold in Escrow (Guardian Needed)";
    } else if (analysis.requires_escrow) {
      if (routeText) routeText.textContent = "Safety protection active: Payment goes into 90-second Escrow so you can cancel if needed.";
      if (continueBtn) continueBtn.disabled = false;
      if (continueLabel) continueLabel.textContent = "Pay with 90s Escrow Safety";
    } else {
      if (routeText) routeText.textContent = "Payment will use the 90-second SafeEscrow hold so you can reclaim it if needed.";
      if (continueBtn) continueBtn.disabled = false;
      if (continueLabel) continueLabel.textContent = "Continue with SafeEscrow";
    }
  }

  triggerVoiceForRisk(analysis) {
    if (!this.voice || !analysis) return;
    const level = (analysis.risk_level || "LOW").toUpperCase();
    if (level === "CRITICAL") {
      this.voice.speakKey("criticalRisk");
    } else if (level === "HIGH") {
      this.voice.speakKey("highRisk");
    } else if (analysis.is_first_time) {
      this.voice.speakKey("firstTimeRecipient");
    }
  }

  replayLastVoice() {
    if (this.latestAnalysis) {
      this.triggerVoiceForRisk(this.latestAnalysis);
    } else if (this.voice) {
      this.voice.speakKey("testAlert");
    }
  }

  escapeHtml(str) {
    return String(str)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;")
      .replaceAll("'", "&#039;");
  }
}
