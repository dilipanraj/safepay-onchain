import { createApiClient } from "./api.js";
import { VoiceAlertController } from "./voice.js";
import { RiskAnalysisController, isValidEthereumAddress } from "./risk.js";

const BASE_SEPOLIA_CHAIN_ID_HEX = "0x14a34"; // 84532

// Friendly starter contacts for the GPay-style "People" quick-pay row
const DEFAULT_PEOPLE = [
  { name: "Dilipan", address: "0x742d35Cc6634C0532925a3b844Bc454e4438f44e", color: "#1a73e8" },
  { name: "Ramesh Store", address: "0x8626f6940E2eb28930eFb4CeF49B2d1F2C9C1199", color: "#0d9488" },
  { name: "Dr. Priya", address: "0xdD2FD4581271e230360230F9337D5c0430Bf44C0", color: "#9333ea" },
  { name: "Ganesh", address: "0xbDA5747bFD65F08deb54cb465eB87D40e51B197E", color: "#e11d48" },
  { name: "Sathish", address: "0x2546BcD3c84621e976D8185a91A922aE77ECEc30", color: "#d97706" },
  { name: "Metro Pharmacy", address: "0xcd3B766CCDd6AE721141F452C550Ca635964ce71", color: "#2563eb" },
];

const state = {
  displayName: "Taniya",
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
  if (!addr || addr.length < 10) return addr || "Not Connected";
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
    const isTarget = sec.id === `view-${viewName}`;
    sec.classList.toggle("hidden", !isTarget);
    sec.classList.toggle("active", isTarget);
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function renderPeopleGrid(filterQuery = "") {
  const grid = document.getElementById("people-grid");
  if (!grid) return;

  const q = filterQuery.trim().toLowerCase();
  const filtered = q
    ? DEFAULT_PEOPLE.filter(
        (p) => p.name.toLowerCase().includes(q) || p.address.toLowerCase().includes(q)
      )
    : DEFAULT_PEOPLE;

  if (!filtered.length) {
    grid.innerHTML = `<p class="empty-msg">No matching contact. Tap <strong>Pay Wallet</strong> above to paste any 0x address.</p>`;
    return;
  }

  grid.innerHTML = filtered
    .map(
      (person) => `
      <button type="button" class="person-btn" data-pay-name="${person.name}" data-pay-address="${person.address}">
        <span class="person-circle" style="background: ${person.color};">${person.name.charAt(0).toUpperCase()}</span>
        <span>${person.name}</span>
      </button>
    `
    )
    .join("");
}

async function connectMetaMask() {
  if (!window.ethereum) {
    showToast("MetaMask not detected — you can still test everything in Demo Mode.");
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

    updateAllUI();
    showToast(`Wallet connected: ${shortAddr(state.walletAddress)}`);
  } catch (err) {
    showToast(err?.message || "Wallet connection cancelled.");
  }
}

function updateAllUI() {
  const initial = (state.displayName || "T").trim().charAt(0).toUpperCase();

  const walletBtnText = document.getElementById("wallet-btn-text");
  const homeWalletText = document.getElementById("home-wallet-pill-text");
  const homeBalance = document.getElementById("home-balance-amount");
  const modalWallet = document.getElementById("modal-wallet-address");
  const avatarInitial = document.getElementById("profile-avatar-initial");
  const avatarLarge = document.getElementById("profile-avatar-large");
  const profileName = document.getElementById("profile-display-name");
  const profileWallet = document.getElementById("profile-wallet-full");
  const profileBal = document.getElementById("profile-stat-balance");

  if (walletBtnText) {
    walletBtnText.textContent = state.walletAddress ? shortAddr(state.walletAddress) : "Connect Wallet";
  }
  if (homeWalletText) {
    homeWalletText.textContent = state.walletAddress
      ? `Wallet: ${shortAddr(state.walletAddress)}`
      : "Wallet: Not Connected";
  }
  if (homeBalance) homeBalance.textContent = state.balance.toFixed(2);
  if (modalWallet) modalWallet.textContent = state.walletAddress || "Connect wallet first";
  if (avatarInitial) avatarInitial.textContent = initial;
  if (avatarLarge) avatarLarge.textContent = initial;
  if (profileName) profileName.textContent = state.displayName || "SafePay User";
  if (profileWallet) profileWallet.textContent = state.walletAddress || "Not connected yet";
  if (profileBal) profileBal.textContent = `${state.balance.toFixed(2)} USDC`;

  renderKillSwitchUI();
  renderGuardianUI();
  renderEscrowList();
  renderHistory();
}

function renderKillSwitchUI() {
  const tileIcon = document.getElementById("killswitch-tile-icon");
  const tileLabel = document.getElementById("grid-killswitch-label");
  const profileSub = document.getElementById("profile-killswitch-sub");
  const profileStatSec = document.getElementById("profile-stat-security");

  if (state.frozen) {
    tileIcon?.classList.add("tile-frozen");
    if (tileLabel) tileLabel.textContent = "Unfreeze Pay";
    if (profileSub) profileSub.textContent = "FROZEN — All outgoing payments are currently blocked";
    if (profileStatSec) profileStatSec.textContent = "FROZEN";
  } else {
    tileIcon?.classList.remove("tile-frozen");
    if (tileLabel) tileLabel.textContent = "Freeze Pay";
    if (profileSub) profileSub.textContent = "Currently UNFROZEN — Tap to freeze all outgoing payments";
    if (profileStatSec) profileStatSec.textContent = "Active";
  }
}

function renderGuardianUI() {
  const activeDisplay = document.getElementById("guardian-active-display");
  if (activeDisplay) {
    activeDisplay.textContent = state.guardianAddress || "Not set yet";
  }

  const approvalsContainer = document.getElementById("guardian-approvals-list");
  if (!approvalsContainer) return;

  const criticalPending = state.escrows.filter(
    (e) => e.status === "Pending" && e.requiresGuardian && !e.guardianApproved
  );

  if (!criticalPending.length) {
    approvalsContainer.innerHTML = `<p class="empty-msg">No critical payments waiting for approval.</p>`;
    return;
  }

  approvalsContainer.innerHTML = criticalPending
    .map(
      (item) => `
      <div class="escrow-item-card">
        <div class="section-row">
          <strong>${item.amount.toFixed(2)} MockUSDC</strong>
          <span class="risk-tag risk-critical">CRITICAL</span>
        </div>
        <p class="small-label">To: ${item.recipientName || shortAddr(item.recipient)}</p>
        <button type="button" class="btn btn-blue btn-sm" data-approve-escrow="${item.id}">
          Approve Payment
        </button>
      </div>
    `
    )
    .join("");
}

function renderEscrowList() {
  const list = document.getElementById("escrow-list");
  const homeBadge = document.getElementById("escrow-home-badge");
  const activeCount = state.escrows.filter((e) => e.status === "Pending").length;

  if (homeBadge) {
    homeBadge.textContent = String(activeCount);
    homeBadge.classList.toggle("hidden", activeCount === 0);
  }

  if (!list) return;
  if (!state.escrows.length) {
    list.innerHTML = `<p class="empty-msg">No payments waiting in Escrow right now.</p>`;
    return;
  }

  const now = Math.floor(Date.now() / 1000);
  list.innerHTML = state.escrows
    .map((esc) => {
      const remaining = Math.max(0, esc.unlockTimestamp - now);
      const isPending = esc.status === "Pending";
      const canRelease = isPending && remaining === 0 && (!esc.requiresGuardian || esc.guardianApproved);

      return `
        <div class="escrow-item-card">
          <div class="section-row">
            <strong>${esc.amount.toFixed(2)} MockUSDC</strong>
            <span class="risk-tag ${esc.status === "Cancelled" ? "risk-high" : esc.status === "Released" ? "risk-low" : "risk-medium"}">
              ${esc.status}
            </span>
          </div>
          <div class="countdown-pill">
            ${isPending ? `${remaining}s left to cancel` : esc.status.toUpperCase()}
          </div>
          <p class="small-label">To: <strong>${esc.recipientName || "Recipient"}</strong> (${shortAddr(esc.recipient)})</p>
          <p class="small-label">${esc.reason || "Safety hold window active"}</p>
          ${
            isPending
              ? `<div class="action-pair">
                  <button type="button" class="btn btn-danger btn-sm" data-cancel-escrow="${esc.id}">
                    Cancel &amp; Get Money Back
                  </button>
                  <button type="button" class="btn btn-light btn-sm" data-release-escrow="${esc.id}" ${canRelease ? "" : "disabled"}>
                    ${canRelease ? "Release Now" : "Locked"}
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
  const recentList = document.getElementById("home-recent-list");
  const filter = document.getElementById("history-filter-risk")?.value || "ALL";

  const filtered =
    filter === "ALL"
      ? state.transactions
      : state.transactions.filter((tx) => tx.riskLevel === filter);

  if (tbody) {
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="empty-msg">No payments recorded yet.</td></tr>`;
    } else {
      tbody.innerHTML = filtered
        .map(
          (tx) => `
          <tr>
            <td><strong>${tx.recipientName || "Recipient"}</strong><br/><span class="mono-code">${shortAddr(tx.recipient)}</span></td>
            <td><strong>${Number(tx.amount).toFixed(2)}</strong> USDC</td>
            <td><span class="risk-tag risk-${tx.riskLevel.toLowerCase()}">${tx.riskLevel} (${tx.riskScore})</span></td>
            <td>${tx.status}</td>
            <td><a class="text-btn" href="https://sepolia.basescan.org/tx/${tx.hash}" target="_blank" rel="noreferrer">${shortAddr(tx.hash)}</a></td>
          </tr>
        `
        )
        .join("");
    }
  }

  if (recentList) {
    const recent = state.transactions.slice(0, 3);
    if (!recent.length) {
      recentList.innerHTML = `<p class="empty-msg">No payments yet. Tap <strong>Add 500 Free Test USDC</strong> above to begin.</p>`;
    } else {
      recentList.innerHTML = recent
        .map(
          (tx) => `
          <div class="list-row">
            <div>
              <strong>${tx.recipientName || shortAddr(tx.recipient)}</strong>
              <div class="small-label">${tx.status} • ${tx.riskLevel} Risk</div>
            </div>
            <strong>${Number(tx.amount).toFixed(2)} USDC</strong>
          </div>
        `
        )
        .join("");
    }
  }
}

document.addEventListener("DOMContentLoaded", () => {
  if (window.lucide) window.lucide.createIcons();

  const apiClient = createApiClient();
  const voice = new VoiceAlertController({ onNotify: showToast });

  // Restore saved user session from login.html if present
  const savedUserRaw = localStorage.getItem("safepay_user_session");
  if (savedUserRaw) {
    try {
      const session = JSON.parse(savedUserRaw);
      if (session?.displayName) state.displayName = session.displayName;
      if (session?.walletAddress) state.walletAddress = session.walletAddress;
      if (session?.preferredLanguage) voice.setLanguage(session.preferredLanguage);
    } catch {
      localStorage.removeItem("safepay_user_session");
    }
  }
  voice.syncUI();

  const riskController = new RiskAnalysisController({
    apiClient,
    voiceController: voice,
    getSenderAddress: () => state.walletAddress,
    getKnownRecipients: () => state.transactions.map((t) => t.recipient),
  });

  // View navigation buttons
  document.querySelectorAll("[data-goto]").forEach((btn) =>
    btn.addEventListener("click", () => switchView(btn.dataset.goto))
  );
  document.getElementById("btn-profile-avatar")?.addEventListener("click", () => switchView("profile"));
  document.getElementById("btn-connect-wallet")?.addEventListener("click", connectMetaMask);

  // People quick-pay grid & search
  renderPeopleGrid();
  document.getElementById("search-people-input")?.addEventListener("input", (e) => {
    renderPeopleGrid(e.target.value);
  });
  document.getElementById("people-grid")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-pay-address]");
    if (!btn) return;
    document.getElementById("input-recipient-name").value = btn.dataset.payName || "";
    document.getElementById("input-recipient-address").value = btn.dataset.payAddress || "";
    switchView("send");
    showToast(`Selected ${btn.dataset.payName}. Enter amount and tap Check Safety.`);
  });

  // Voice controls (header + profile)
  const onLangChange = (e) => voice.setLanguage(e.target.value);
  document.getElementById("voice-lang-select")?.addEventListener("change", onLangChange);
  document.getElementById("profile-lang-select")?.addEventListener("change", onLangChange);
  document.getElementById("btn-voice-mute")?.addEventListener("click", () => {
    const muted = voice.toggleMute();
    showToast(muted ? "Voice alerts muted." : "Voice alerts turned on.");
  });
  document.getElementById("btn-grid-voice")?.addEventListener("click", () => voice.speakKey("testAlert"));
  document.getElementById("btn-replay-voice")?.addEventListener("click", () => riskController.replayLastVoice());

  // Free Testnet MockUSDC Faucet
  const mintTestUsdc = () => {
    state.balance += 500;
    updateAllUI();
    showToast("+500.00 free synthetic MockUSDC added (testnet only).");
  };
  document.getElementById("btn-pill-faucet")?.addEventListener("click", mintTestUsdc);
  document.getElementById("btn-grid-faucet")?.addEventListener("click", mintTestUsdc);

  // Copy Wallet Address & Receive Modal
  const copyAddress = () => {
    if (!state.walletAddress) return showToast("Connect your wallet or sign in first.");
    navigator.clipboard.writeText(state.walletAddress);
    showToast("Wallet address copied!");
  };
  document.getElementById("btn-pill-copy-wallet")?.addEventListener("click", copyAddress);
  document.getElementById("btn-modal-copy")?.addEventListener("click", copyAddress);

  const receiveModal = document.getElementById("receive-modal");
  const openReceive = () => receiveModal?.classList.remove("hidden");
  document.getElementById("btn-grid-receive")?.addEventListener("click", openReceive);
  document.getElementById("btn-profile-receive")?.addEventListener("click", openReceive);
  document.getElementById("btn-close-receive")?.addEventListener("click", () => receiveModal?.classList.add("hidden"));

  // Emergency Kill Switch toggle
  const toggleKillSwitch = () => {
    state.frozen = !state.frozen;
    renderKillSwitchUI();
    if (state.frozen) {
      voice.speakKey("killSwitchActive");
      showToast("Emergency Kill Switch ON: All outgoing payments are frozen.");
    } else {
      showToast("Payments unfrozen. You can send again.");
    }
  };
  document.getElementById("btn-grid-killswitch")?.addEventListener("click", toggleKillSwitch);
  document.getElementById("btn-profile-killswitch")?.addEventListener("click", toggleKillSwitch);

  // Safety & Risk Check Form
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

  // Execute Payment -> Direct or 90s Escrow
  document.getElementById("btn-continue-payment")?.addEventListener("click", () => {
    if (state.frozen) {
      voice.speakKey("killSwitchActive");
      return showToast("Blocked: Emergency Kill Switch is ON. Unfreeze payments first.");
    }
    const analysis = riskController.latestAnalysis;
    const payload = riskController.latestPayload;
    if (!analysis || !payload) return showToast("Tap 'Check Safety Before Paying' first.");

    if (payload.amount > state.balance) {
      return showToast("Not enough MockUSDC. Tap 'Add 500 Free Test USDC' on the Home screen.");
    }

    state.balance -= payload.amount;
    const txHash = `0x${crypto.randomUUID().replaceAll("-", "")}${crypto.randomUUID().replaceAll("-", "").slice(0, 32)}`;

    if (analysis.requires_escrow) {
      state.escrows.unshift({
        id: `esc_${Date.now()}`,
        recipient: payload.recipient_address,
        recipientName: payload.recipient_name,
        amount: payload.amount,
        reason: (analysis.reasons && analysis.reasons[0]) || "Safety hold window",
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
        status: "In 90s Escrow",
        timestamp: Date.now(),
        hash: txHash,
      });
      persistLocalState();
      updateAllUI();
      voice.speakKey("escrowLocked");
      switchView("escrow");
      showToast("Held safely in Escrow for 90 seconds. Tap Cancel anytime to reclaim.");
    } else {
      state.transactions.unshift({
        recipient: payload.recipient_address,
        recipientName: payload.recipient_name,
        amount: payload.amount,
        riskLevel: analysis.risk_level,
        riskScore: analysis.risk_score,
        status: "Paid",
        timestamp: Date.now(),
        hash: txHash,
      });
      persistLocalState();
      updateAllUI();
      switchView("history");
      showToast("Payment sent safely!");
    }
  });

  // Escrow Cancel / Release & Guardian Approval clicks
  document.body.addEventListener("click", (e) => {
    const cancelId = e.target.closest("[data-cancel-escrow]")?.dataset.cancelEscrow;
    if (cancelId) {
      const esc = state.escrows.find((item) => item.id === cancelId);
      if (esc && esc.status === "Pending") {
        esc.status = "Cancelled";
        state.balance += esc.amount;
        const tx = state.transactions.find((t) => t.recipient === esc.recipient && t.status === "In 90s Escrow");
        if (tx) tx.status = "Cancelled & Refunded";
        persistLocalState();
        updateAllUI();
        showToast(`Cancelled! ${esc.amount.toFixed(2)} MockUSDC returned to your balance.`);
      }
    }

    const releaseId = e.target.closest("[data-release-escrow]")?.dataset.releaseEscrow;
    if (releaseId) {
      const esc = state.escrows.find((item) => item.id === releaseId);
      if (esc && esc.status === "Pending") {
        esc.status = "Released";
        const tx = state.transactions.find((t) => t.recipient === esc.recipient && t.status === "In 90s Escrow");
        if (tx) tx.status = "Paid";
        persistLocalState();
        updateAllUI();
        showToast("Payment released to recipient.");
      }
    }

    const approveId = e.target.closest("[data-approve-escrow]")?.dataset.approveEscrow;
    if (approveId) {
      const esc = state.escrows.find((item) => item.id === approveId);
      if (esc) {
        esc.guardianApproved = true;
        persistLocalState();
        updateAllUI();
        showToast("Trusted Guardian approved this payment.");
      }
    }
  });

  // Trusted Guardian form
  document.getElementById("guardian-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const addr = document.getElementById("input-guardian-address").value.trim();
    if (!isValidEthereumAddress(addr)) {
      return showToast("Please enter a valid 0x guardian wallet address.");
    }
    state.guardianAddress = addr;
    persistLocalState();
    renderGuardianUI();
    showToast("Trusted Guardian saved!");
  });

  document.getElementById("history-filter-risk")?.addEventListener("change", renderHistory);

  setInterval(renderEscrowList, 1000);
  updateAllUI();
});