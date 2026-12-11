/**
 * Pre-transaction AI & deterministic risk analysis controller for SafePay Onchain.
 */

const RISK_STYLES = {
  LOW: { pillClass: "risk-low", barColor: "var(--risk-low)" },
  MEDIUM: { pillClass: "risk-medium", barColor: "var(--risk-medium)" },
  HIGH: { pillClass: "risk-high", barColor: "var(--risk-high)" },
  CRITICAL: { pillClass: "risk-critical", barColor: "var(--risk-critical)" },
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
    reasons.push("Recipient matches the burn/zero address (0x000...000).");
    warnings.push("Sending tokens to the zero address results in permanent loss.");
  }

  if (isSelfTransfer) {
    score += 20;
    reasons.push("Sender and recipient wallet addresses are identical.");
  }

  if (isFirstTime) {
    score += 30;
    reasons.push("First-time recipient with no prior transfer history from this wallet.");
    warnings.push("Verify every character of the recipient address before confirming.");
  } else {
    reasons.push("Recipient appears in your previous SafePay transfer history.");
  }

  if (numericAmount >= 1000) {
    score += 45;
    reasons.push(`Large transfer amount (${numericAmount} MockUSDC) exceeds standard threshold.`);
    warnings.push("Critical amount detected — Trusted Guardian approval recommended.");
  } else if (numericAmount >= 250) {
    score += 28;
    reasons.push(`Elevated transfer amount (${numericAmount} MockUSDC) flagged for escrow protection.`);
  }

  if (!recipientName || recipientName.trim().length < 2) {
    score += 10;
    reasons.push("Recipient display name is missing or too short for label verification.");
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

  reasons.push("Evaluated using local deterministic fallback rules.");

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
  constructor({ apiClient, voiceController, getSenderAddress, getKnownRecipients, onNotify }) {
    this.apiClient = apiClient;
    this.voice = voiceController;
    this.getSenderAddress = getSenderAddress;
    this.getKnownRecipients = getKnownRecipients || (() => []);
    this.onNotify = typeof onNotify === "function" ? onNotify : () => {};
    this.latestAnalysis = null;
    this.latestPayload = null;
  }

  async analyzePayment({ recipientAddress, recipientName, amount, note }) {
    const cleanRecipient = recipientAddress.trim();
    if (!isValidEthereumAddress(cleanRecipient)) {
      throw new Error("Invalid Ethereum wallet address. Enter a valid 42-character 0x address.");
    }

    const numericAmount = Number(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      throw new Error("Enter a valid MockUSDC amount greater than 0.");
    }

    const senderAddress = this.getSenderAddress() || "0x0000000000000000000000000000000000000001";
    const knownRecipients = this.getKnownRecipients();
    const isFirstTime = !knownRecipients.some(
      (addr) => addr.toLowerCase() === cleanRecipient.toLowerCase()
    );

    const requestBody = {
      sender_address: senderAddress,
      recipient_address: cleanRecipient,
      amount: numericAmount,
      recipient_name: recipientName.trim(),
      is_first_time_recipient: isFirstTime,
      address_verified: true,
      note: (note || "").trim(),
    };

    let result;
    try {
      if (this.apiClient && typeof this.apiClient.analyzeRisk === "function") {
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
    } catch {
      result = evaluateLocalFallbackRisk({
        senderAddress,
        recipientAddress: cleanRecipient,
        amount: numericAmount,
        recipientName,
        knownRecipients,
      });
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
      badge.className = `risk-pill ${style.pillClass}`;
      badge.textContent = `${level} RISK`;
    }

    if (scoreNum) scoreNum.textContent = String(score);
    if (scoreBar) {
      scoreBar.style.width = `${score}%`;
      scoreBar.style.background = style.barColor;
    }

    if (actionEl) actionEl.textContent = analysis.recommended_action || "PROCEED";
    if (firstTimeEl) firstTimeEl.textContent = analysis.is_first_time ? "First-Time" : "Known";
    if (amountEl) amountEl.textContent = analysis.unusual_amount ? "Unusual / High" : "Normal";
    if (addressEl) addressEl.textContent = analysis.address_valid ? "Valid 0x" : "Invalid";

    if (reasonsList) {
      reasonsList.innerHTML = (analysis.reasons || [])
        .map((r) => `<li>${this.escapeHtml(r)}</li>`)
        .join("");
    }

    if (warningsList) {
      warningsList.innerHTML = (analysis.warnings || [])
        .map((w) => `<li>${this.escapeHtml(w)}</li>`)
        .join("");
    }

    if (analysis.recommended_action === "BLOCK") {
      if (routeText) routeText.textContent = "This transfer is flagged as unsafe and blocked from submission.";
      if (continueBtn) continueBtn.disabled = true;
      if (continueLabel) continueLabel.textContent = "Transfer Blocked";
    } else if (analysis.requires_guardian) {
      if (routeText) routeText.textContent = "Critical risk: Funds will lock in SafeEscrow (90s) AND require Trusted Guardian approval onchain.";
      if (continueBtn) continueBtn.disabled = false;
      if (continueLabel) continueLabel.textContent = "Lock in Escrow (Guardian Required)";
    } else if (analysis.requires_escrow) {
      if (routeText) routeText.textContent = "Elevated risk: Payment will route into SafeEscrow.sol with a 90-second cancellation window.";
      if (continueBtn) continueBtn.disabled = false;
      if (continueLabel) continueLabel.textContent = "Lock in SafeEscrow (90s Window)";
    } else {
      if (routeText) routeText.textContent = "Low risk: Transfer can settle directly on Base Sepolia.";
      if (continueBtn) continueBtn.disabled = false;
      if (continueLabel) continueLabel.textContent = "Send Direct Payment";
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