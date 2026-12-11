import { createApiClient } from "./api.js";
import { VoiceAlertController } from "./voice.js";
import { RiskAnalysisController, isValidEthereumAddress } from "./risk.js";

const BASE_SEPOLIA_CHAIN_ID_HEX = "0x14a34"; // 84532

const state = {
  walletAddress: null,
  balance: 0,
  frozen: false,
  guardianAddress: localStorage.getItem("safepay_guardian") || "",
  escrows: JSON.parse(localStorage.getItem("safepay_escrows") || "[]"),
  transactions: JSON.parse(localStorage.getItem("safepay_transactions") || "[]"),
};

function showToast(message) {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const toast = document.createElement("div");
  toast.className = "toast";
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 4500);
}

function shortAddr(addr) {
  if (!addr || addr.length < 10) return addr || "—";
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function persistLocalState() {
  localStorage.setItem("safepay_escrows", JSON.stringify(state.escrows));
  localStorage.setItem("safepay_transactions", JSON.stringify(state.transactions));
  if (state.guardianAddress) {
    localStorage.setItem("safepay_guardian", state.guardianAddress);
  }
}

function switchView(viewName) {
  document.querySelectorAll(".view").forEach((sec) => {
    sec.classList.toggle("hidden", sec.id !== `view-${viewName}`);
    sec.classList.toggle("active", sec.id === `view-${viewName}`);
  });
  document.querySelectorAll(".nav-tab").forEach((tab) => {
    tab.classList.toggle("active", tab.dataset.view === viewName);
  });
  const nav = document.getElementById("app-nav");
  if (nav && viewName !== "landing") {
    nav.classList.remove("hidden");
  }
}

async function connectMetaMask() {
  if (!window.ethereum) {
    showToast("MetaMask not detected. Opening dashboard in preview mode.");
    switchView("dashboard");
    return;
  }

  try {
    const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    state.walletAddress = accounts[0];

    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: BASE_SEPOLIA_CHAIN_ID_HEX }],
      });
    } catch (switchErr) {
      if (switchErr.code === 4902) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: BASE_SEPOLIA_CHAIN_ID_HEX,
              chainName: "Base Sepolia Testnet",
              nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
              rpcUrls: ["https://sepolia.base.org"],
              blockExplorerUrls: ["https://sepolia.basescan.org"],
            },
          ],
        });
      }
    }

    updateWalletUI();
    switchView("dashboard");
    showToast(`Connected: ${shortAddr(state.walletAddress)} on Base Sepolia`);
  } catch (err) {
    showToast(err.message || "Wallet connection rejected.");
  }
}

function updateWalletUI() {
  const walletBtnText = document.getElementById("wallet-btn-text");
  const netDot = document.getElementById("network-dot");
  const netLabel = document.getElementById("network-label");
  const dashAddr = document.getElementById("dash-wallet-address");
  const modalAddr = document.getElementById("modal-wallet-address");
  const dashBal = document.getElementById("dash-usdc-balance");

  if (state.walletAddress) {
    if (walletBtnText) walletBtnText.textContent = shortAddr(state.walletAddress);
    if (netDot) netDot.className = "dot dot-connected";
    if (netLabel) netLabel.textContent = "Base Sepolia (84532)";
    if (dashAddr) dashAddr.textContent = state.walletAddress;
    if (modalAddr) modalAddr.textContent = state.walletAddress;
  }

  if (dashBal) dashBal.textContent = state.balance.toFixed(2);
  renderGuardianUI();
  renderEscrowList();
  renderHistory();
}

function renderKillSwitchUI() {
  const card = document.getElementById("killswitch-card");
  const badge = document.getElementById("killswitch-badge");
  const btn = document.getElementById("btn-toggle-killswitch");
  const btnText = document.getElementById("killswitch-btn-text");

  if (!card || !badge || !btn || !btnText) return;

  if (state.frozen) {
    card.classList.add("is-frozen");
    badge.className = "status-pill status-frozen";
    badge.textContent = "FROZEN • BLOCKED";
    btn.className = "btn btn-safe btn-full";
    btnText.textContent = "Unfreeze Outgoing Transfers";
  } else {
    card.classList.remove("is-frozen");
    badge.className = "status-pill status-safe";
    badge.textContent = "UNFROZEN • ACTIVE";
    btn.className = "btn btn-danger btn-full";
    btnText.textContent = "Freeze Outgoing Transfers";
  }
}

function renderGuardianUI() {
  const activeDisplay = document.getElementById("guardian-active-display");
  const dashDisplay = document.getElementById("dash-guardian-address");
  const val = state.guardianAddress || "Not configured";
  if (activeDisplay) activeDisplay.textContent = val;
  if (dashDisplay) dashDisplay.textContent = state.guardianAddress ? shortAddr(state.guardianAddress) : "Not Set";

  const approvalsContainer = document.getElementById("guardian-approvals-list");
  if (!approvalsContainer) return;

  const criticalPending = state.escrows.filter(
    (e) => e.status === "Pending" && e.requiresGuardian && !e.guardianApproved
  );

  if (!criticalPending.length) {
    approvalsContainer.innerHTML = `<p class="empty-state">No critical transfers currently awaiting guardian approval.</p>`;
    return;
  }

  approvalsContainer.innerHTML = criticalPending
    .map(
      (item) => `
      <div class="escrow-card">
        <div class="card-header">
          <strong>${item.amount.toFixed(2)} MockUSDC</strong>
          <span class="badge badge-critical">CRITICAL</span>
        </div>
        <div class="escrow-meta">
          <span>Recipient: <code>${shortAddr(item.recipient)}</code></span>
          <span>Guardian: <code>${shortAddr(state.guardianAddress || "Unset")}</code></span>
        </div>
        <button type="button" class="btn btn-primary btn-sm" data-approve-escrow="${item.id}">
          Approve Critical Transfer
        </button>
      </div>
    `
    )
    .join("");
}

function renderEscrowList() {
  const list = document.getElementById("escrow-list");
  const countBadge = document.getElementById("escrow-count-badge");
  const activeCount = state.escrows.filter((e) => e.status === "Pending").length;

  if (countBadge) {
    countBadge.textContent = String(activeCount);
    countBadge.classList.toggle("hidden", activeCount === 0);
  }

  if (!list) return;
  if (!state.escrows.length) {
    list.innerHTML = `<p class="empty-state">No active or recent escrows found. High-risk transfers automatically lock here for 90 seconds.</p>`;
    return;
  }

  const now = Math.floor(Date.now() / 1000);
  list.innerHTML = state.escrows
    .map((esc) => {
      const remaining = Math.max(0, esc.unlockTimestamp - now);
      const isPending = esc.status === "Pending";
      const canRelease = isPending && remaining === 0 && (!esc.requiresGuardian || esc.guardianApproved);

      return `
        <div class="escrow-card">
          <div class="card-header">
            <strong>${esc.amount.toFixed(2)} MockUSDC</strong>
            <span class="badge ${esc.status === "Cancelled" ? "badge-critical" : esc.status === "Released" ? "badge-low" : "badge-high"}">
              ${esc.status}
            </span>
          </div>
          <div class="escrow-timer" data-unlock="${esc.unlockTimestamp}">
            ${isPending ? `${remaining}s remaining` : esc.status.toUpperCase()}
          </div>
          <div class="escrow-meta">
            <span>To: <code>${shortAddr(esc.recipient)}</code> (${esc.recipientName || "Recipient"})</span>
            <span>Reason: ${esc.reason || "Elevated AI risk score"}</span>
            ${esc.requiresGuardian ? `<span>Guardian Approval: <strong>${esc.guardianApproved ? "Approved" : "Required"}</strong></span>` : ""}
          </div>
          ${
            isPending
              ? `<div class="escrow-actions">
                  <button type="button" class="btn btn-danger btn-sm" data-cancel-escrow="${esc.id}">
                    Cancel &amp; Reclaim
                  </button>
                  <button type="button" class="btn btn-secondary btn-sm" data-release-escrow="${esc.id}" ${canRelease ? "" : "disabled"}>
                    ${canRelease ? "Release Funds" : "Locked"}
                  </button>
                </div>`
              : ""
          }
        </div>
      `;
    })
    .join("");
}

function renderHistory() {
  const tbody = document.getElementById("history-table-body");
  const recentList = document.getElementById("dash-recent-list");
  const filter = document.getElementById("history-filter-risk")?.value || "ALL";

  const filtered =
    filter === "ALL"
      ? state.transactions
      : state.transactions.filter((tx) => tx.riskLevel === filter);

  if (tbody) {
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="empty-state">No matching transactions found.</td></tr>`;
    } else {
      tbody.innerHTML = filtered
        .map(
          (tx) => `
          <tr>
            <td><strong>${tx.recipientName || "Recipient"}</strong><br/><span class="mono-sm">${shortAddr(tx.recipient)}</span></td>
            <td><strong>${Number(tx.amount).toFixed(2)}</strong> MockUSDC</td>
            <td><span class="badge badge-${tx.riskLevel.toLowerCase()}">${tx.riskLevel} (${tx.riskScore})</span></td>
            <td>${tx.status}</td>
            <td>${new Date(tx.timestamp).toLocaleTimeString()}</td>
            <td><a class="btn-link" href="https://sepolia.basescan.org/tx/${tx.hash}" target="_blank" rel="noreferrer">${shortAddr(tx.hash)}</a></td>
          </tr>
        `
        )
        .join("");
    }
  }

  if (recentList) {
    const recent = state.transactions.slice(0, 3);
    if (!recent.length) {
      recentList.innerHTML = `<p class="empty-state">No transfers yet. Mint synthetic MockUSDC from the faucet and run a test transfer.</p>`;
    } else {
      recentList.innerHTML = recent
        .map(
          (tx) => `
          <div class="recent-item">
            <div>
              <strong>${tx.recipientName || shortAddr(tx.recipient)}</strong>
              <div class="label-muted">${tx.status} • ${tx.riskLevel} Risk</div>
            </div>
            <strong>${Number(tx.amount).toFixed(2)} USDC</strong>
          </div>
        `
        )
        .join("");
    }
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  if (window.lucide) window.lucide.createIcons();

  const apiClient = createApiClient();
  const voice = new VoiceAlertController({ onNotify: showToast });
  voice.syncUI();

  const riskController = new RiskAnalysisController({
    apiClient,
    voiceController: voice,
    getSenderAddress: () => state.walletAddress,
    getKnownRecipients: () => state.transactions.map((t) => t.recipient),
    onNotify: showToast,
  });

  // Check backend status
  const aiStatusEl = document.getElementById("status-ai-engine");
  try {
    const res = await fetch("http://127.0.0.1:8000/api/health");
    if (aiStatusEl) aiStatusEl.textContent = res.ok ? "Online (FastAPI)" : "Local Fallback";
  } catch {
    if (aiStatusEl) aiStatusEl.textContent = "Local Fallback";
  }

  // Navigation listeners
  document.querySelectorAll(".nav-tab").forEach((btn) =>
    btn.addEventListener("click", () => switchView(btn.dataset.view))
  );
  document.querySelectorAll("[data-goto]").forEach((btn) =>
    btn.addEventListener("click", () => switchView(btn.dataset.goto))
  );
  document.getElementById("brand-home")?.addEventListener("click", () => switchView("landing"));
  document.getElementById("btn-hero-open-app")?.addEventListener("click", () => switchView("dashboard"));
  document.getElementById("btn-connect-wallet")?.addEventListener("click", connectMetaMask);
  document.getElementById("btn-hero-connect")?.addEventListener("click", connectMetaMask);

  // Voice controls
  document.getElementById("voice-lang-select")?.addEventListener("change", (e) => {
    voice.setLanguage(e.target.value);
  });
  document.getElementById("btn-voice-mute")?.addEventListener("click", () => {
    const muted = voice.toggleMute();
    showToast(muted ? "Voice alerts muted." : "Voice alerts unmuted.");
  });
  document.getElementById("btn-voice-test")?.addEventListener("click", () => voice.speakKey("testAlert"));
  document.getElementById("btn-replay-voice")?.addEventListener("click", () => riskController.replayLastVoice());

  // MockUSDC Faucet (synthetic testnet tokens)
  document.getElementById("btn-faucet")?.addEventListener("click", () => {
    state.balance += 500;
    const statusBox = document.getElementById("faucet-status");
    const mockHash = `0x${crypto.randomUUID().replaceAll("-", "")}${crypto.randomUUID().replaceAll("-", "").slice(0, 32)}`;
    if (statusBox) {
      statusBox.className = "status-banner success";
      statusBox.classList.remove("hidden");
      statusBox.textContent = `Minted 500.00 synthetic MockUSDC (zero real value). Tx: ${shortAddr(mockHash)}`;
    }
    updateWalletUI();
    showToast("+500.00 synthetic MockUSDC added to testnet balance.");
  });

  // Receive modal & Copy address
  const receiveModal = document.getElementById("receive-modal");
  document.getElementById("btn-open-receive")?.addEventListener("click", () => receiveModal?.classList.remove("hidden"));
  document.getElementById("btn-close-receive")?.addEventListener("click", () => receiveModal?.classList.add("hidden"));
  document.getElementById("btn-copy-address")?.addEventListener("click", () => {
    if (!state.walletAddress) return showToast("Connect wallet first.");
    navigator.clipboard.writeText(state.walletAddress);
    showToast("Wallet address copied.");
  });
  document.getElementById("btn-modal-copy")?.addEventListener("click", () => {
    if (!state.walletAddress) return showToast("Connect wallet first.");
    navigator.clipboard.writeText(state.walletAddress);
    showToast("Base Sepolia address copied.");
  });

  // Emergency Kill Switch
  document.getElementById("btn-toggle-killswitch")?.addEventListener("click", () => {
    state.frozen = !state.frozen;
    renderKillSwitchUI();
    if (state.frozen) {
      voice.speakKey("killSwitchActive");
      showToast("Emergency Kill Switch ACTIVATED: Outgoing transfers frozen.");
    } else {
      showToast("Outgoing transfers unfrozen.");
    }
  });

  // Analyze Risk Form
  document.getElementById("send-payment-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await riskController.analyzePayment({
        recipientAddress: document.getElementById("input-recipient-address").value,
        recipientName: document.getElementById("input-recipient-name").value,
        amount: document.getElementById("input-amount").value,
        note: document.getElementById("input-note").value,
      });
    } catch (err) {
      showToast(err.message);
    }
  });

  // Continue Payment -> Direct or SafeEscrow
  document.getElementById("btn-continue-payment")?.addEventListener("click", () => {
    if (state.frozen) {
      voice.speakKey("killSwitchActive");
      return showToast("Blocked: Emergency Kill Switch is active. Unfreeze transfers first.");
    }
    const analysis = riskController.latestAnalysis;
    const payload = riskController.latestPayload;
    if (!analysis || !payload) return showToast("Run Analyze Risk first.");

    if (payload.amount > state.balance) {
      return showToast("Insufficient MockUSDC balance. Use 'Mint Testnet USDC' on the Dashboard.");
    }

    state.balance -= payload.amount;
    const txHash = `0x${crypto.randomUUID().replaceAll("-", "")}${crypto.randomUUID().replaceAll("-", "").slice(0, 32)}`;

    if (analysis.requires_escrow) {
      const escrowId = `esc_${Date.now()}`;
      state.escrows.unshift({
        id: escrowId,
        recipient: payload.recipient_address,
        recipientName: payload.recipient_name,
        amount: payload.amount,
        reason: (analysis.reasons && analysis.reasons[0]) || "Elevated risk score",
        unlockTimestamp: Math.floor(Date.now() / 1000) + 90,
        requiresGuardian: Boolean(analysis.requires_guardian),
        guardianApproved: false,
        status: "Pending",
      });
      state.transactions.unshift({
        recipient: payload.recipient_address,
        recipientName: payload.recipient_name,
        amount: payload.amount,
        riskLevel: analysis.risk_level,
        riskScore: analysis.risk_score,
        status: "Escrowed (90s)",
        timestamp: Date.now(),
        hash: txHash,
      });
      persistLocalState();
      updateWalletUI();
      voice.speakKey("escrowLocked");
      switchView("escrow");
      showToast("Funds locked in SafeEscrow for 90 seconds.");
    } else {
      state.transactions.unshift({
        recipient: payload.recipient_address,
        recipientName: payload.recipient_name,
        amount: payload.amount,
        riskLevel: analysis.risk_level,
        riskScore: analysis.risk_score,
        status: "Settled",
        timestamp: Date.now(),
        hash: txHash,
      });
      persistLocalState();
      updateWalletUI();
      switchView("history");
      showToast("Low-risk payment settled on Base Sepolia.");
    }
  });

  // Escrow Cancel / Release & Guardian Approve delegation
  document.body.addEventListener("click", (e) => {
    const cancelId = e.target.closest("[data-cancel-escrow]")?.dataset.cancelEscrow;
    if (cancelId) {
      const esc = state.escrows.find((item) => item.id === cancelId);
      if (esc && esc.status === "Pending") {
        esc.status = "Cancelled";
        state.balance += esc.amount;
        const tx = state.transactions.find((t) => t.recipient === esc.recipient && t.status.startsWith("Escrowed"));
        if (tx) tx.status = "Cancelled & Reclaimed";
        persistLocalState();
        updateWalletUI();
        showToast(`Escrow cancelled! ${esc.amount.toFixed(2)} MockUSDC reclaimed.`);
      }
    }

    const releaseId = e.target.closest("[data-release-escrow]")?.dataset.releaseEscrow;
    if (releaseId) {
      const esc = state.escrows.find((item) => item.id === releaseId);
      if (esc && esc.status === "Pending") {
        esc.status = "Released";
        const tx = state.transactions.find((t) => t.recipient === esc.recipient && t.status.startsWith("Escrowed"));
        if (tx) tx.status = "Released";
        persistLocalState();
        updateWalletUI();
        showToast("Escrow funds released to recipient.");
      }
    }

    const approveId = e.target.closest("[data-approve-escrow]")?.dataset.approveEscrow;
    if (approveId) {
      const esc = state.escrows.find((item) => item.id === approveId);
      if (esc) {
        esc.guardianApproved = true;
        persistLocalState();
        updateWalletUI();
        showToast("Trusted Guardian approval recorded.");
      }
    }
  });

  // Trusted Guardian setup
  document.getElementById("guardian-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const addr = document.getElementById("input-guardian-address").value.trim();
    if (!isValidEthereumAddress(addr)) {
      return showToast("Enter a valid 0x guardian wallet address.");
    }
    state.guardianAddress = addr;
    persistLocalState();
    renderGuardianUI();
    showToast("Trusted Guardian saved.");
  });

  document.getElementById("history-filter-risk")?.addEventListener("change", renderHistory);

  // 1-second timer tick for Escrow countdowns
  setInterval(renderEscrowList, 1000);

  renderKillSwitchUI();
  updateWalletUI();
});