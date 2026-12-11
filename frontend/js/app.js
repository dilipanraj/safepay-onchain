import { createApiClient } from "./api.js";
import { VoiceAlertController } from "./voice.js";
import { RiskAnalysisController, isValidEthereumAddress } from "./risk.js";
import { connectWallet, getMockUsdcBalance, claimFaucet, approveSafeEscrow, createEscrow,
  cancelAndReclaim, releaseEscrow, approveEscrowByGuardian, setTrustedGuardian,
  getTrustedGuardian, isOutgoingFrozen, freezeOutgoing, unfreezeOutgoing, getEscrow } from "./wallet.js";

const apiClient = createApiClient();
let activeVoiceController = null;

const DEFAULT_CONTACTS = [
  { name: "Dilipan", phone: "9876543210", address: "0x742d35Cc6634C0532925a3b844Bc454e4438f44e", color: "#1a73e8" },
  { name: "Ramesh Store", phone: "9123456780", address: "0x8626f6940E2eb28930eFb4CeF49B2d1F2C9C1199", color: "#0d9488" },
  { name: "Dr. Priya", phone: "9840123456", address: "0xdD2FD4581271e230360230F9337D5c0430Bf44C0", color: "#9333ea" },
  { name: "Ganesh", phone: "9940223344", address: "0xbDA5747bFD65F08deb54cb465eB87D40e51B197E", color: "#e11d48" },
  { name: "Sathish", phone: "9790112233", address: "0x2546BcD3c84621e976D8185a91A922aE77ECEc30", color: "#d97706" },
  { name: "Metro Pharmacy", phone: "9884556677", address: "0xcd3B766CCDd6AE721141F452C550Ca635964ce71", color: "#2563eb" },
];

const DEFAULT_BANKS = [
  { id: "bank_1", bankName: "State Bank of India", shortCode: "SBI", last4: "1466", accountType: "Savings account", primary: true },
  { id: "bank_2", bankName: "Indian Bank", shortCode: "IB", last4: "3333", accountType: "Savings account", primary: false },
];

const state = {
  displayName: "Taniya",
  phoneNumber: "+91 98765 43210",
  walletAddress: null,
  chainId: null,
  demoMode: false,
  balance: 0,
  frozen: false,
  guardianAddress: localStorage.getItem("safepay_guardian") || "",
  bankAccounts: JSON.parse(localStorage.getItem("safepay_banks") || "null") || DEFAULT_BANKS,
  escrows: JSON.parse(localStorage.getItem("safepay_escrows") || "[]"),
  transactions: JSON.parse(localStorage.getItem("safepay_transactions") || "[]"),
  cameraStream: null,
  qrScanTimer: null,
  voiceAlertsEnabled: true,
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
  localStorage.setItem("safepay_banks", JSON.stringify(state.bankAccounts));
  localStorage.setItem("safepay_escrows", JSON.stringify(state.escrows));
  localStorage.setItem("safepay_transactions", JSON.stringify(state.transactions));
  if (state.guardianAddress) {
    localStorage.setItem("safepay_guardian", state.guardianAddress);
  }
}

function stopQrCamera() {
  if (state.qrScanTimer) {
    clearInterval(state.qrScanTimer);
    state.qrScanTimer = null;
  }
  if (state.cameraStream) {
    state.cameraStream.getTracks().forEach((track) => track.stop());
    state.cameraStream = null;
  }
  const video = document.getElementById("qr-video");
  if (video) video.srcObject = null;
  const status = document.getElementById("qr-camera-status");
  if (status) status.textContent = "Camera is off. Tap Start Camera or use a sample QR on the right.";
}

function switchView(viewName) {
  if (viewName !== "scanner") stopQrCamera();
  document.querySelectorAll(".view").forEach((sec) => {
    const isTarget = sec.id === `view-${viewName}`;
    sec.classList.toggle("hidden", !isTarget);
    sec.classList.toggle("active", isTarget);
  });
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function openSendWithRecipient({ name = "", address = "" }) {
  const nameInput = document.getElementById("input-recipient-name");
  const addrInput = document.getElementById("input-recipient-address");
  if (nameInput) nameInput.value = name;
  if (addrInput) addrInput.value = address;
  switchView("send");
}

function parseQrPayload(rawText) {
  const text = (rawText || "").trim();
  if (!text) return null;
  const ethMatch = text.match(/(0x[a-fA-F0-9]{40})/);
  if (ethMatch) {
    return { name: "Scanned QR Recipient", address: ethMatch[1] };
  }
  return null;
}

async function startQrCamera() {
  const video = document.getElementById("qr-video");
  const status = document.getElementById("qr-camera-status");
  if (!video || !navigator.mediaDevices?.getUserMedia) {
    showToast("Camera not available in this browser — use a Quick Test Merchant QR on the right.");
    return;
  }

  try {
    stopQrCamera();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" },
    });
    state.cameraStream = stream;
    video.srcObject = stream;
    if (status) status.textContent = "Camera active — hold a wallet QR code inside the blue frame.";

    if ("BarcodeDetector" in window) {
      const detector = new window.BarcodeDetector({ formats: ["qr_code"] });
      state.qrScanTimer = setInterval(async () => {
        try {
          const codes = await detector.detect(video);
          if (codes && codes.length > 0) {
            const parsed = parseQrPayload(codes[0].rawValue);
            if (parsed) {
              stopQrCamera();
              showToast(`QR scanned: ${shortAddr(parsed.address)}`);
              openSendWithRecipient(parsed);
            }
          }
        } catch {
          // Ignore single-frame decode errors
        }
      }, 600);
    } else if (status) {
      status.textContent = "Camera preview running. Paste the QR text or tap a Quick Test Merchant QR on the right.";
    }
  } catch {
    showToast("Camera permission denied — tap a Quick Test Merchant QR on the right to continue.");
  }
}

function renderPeopleAndContacts(filterQuery = "") {
  const q = filterQuery.trim().toLowerCase();
  const filtered = q
    ? DEFAULT_CONTACTS.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.phone.includes(q) ||
          c.address.toLowerCase().includes(q)
      )
    : DEFAULT_CONTACTS;

  const peopleGrid = document.getElementById("people-grid");
  if (peopleGrid) {
    peopleGrid.innerHTML = filtered.length
      ? filtered
          .map(
            (person) => `
            <button type="button" class="person-btn" data-pay-name="${person.name}" data-pay-address="${person.address}">
              <span class="person-circle" style="background: ${person.color};">${person.name.charAt(0).toUpperCase()}</span>
              <span>${person.name}</span>
            </button>
          `
          )
          .join("")
      : `<p class="empty-msg">No matching contact. Tap <strong>Pay UPI ID or 0x</strong> above to enter any wallet.</p>`;
  }

  const fullList = document.getElementById("full-contacts-list");
  if (fullList) {
    fullList.innerHTML = filtered.length
      ? filtered
          .map(
            (person) => `
            <button type="button" class="gpay-menu-item" data-pay-name="${person.name}" data-pay-address="${person.address}">
              <span class="person-circle" style="background: ${person.color}; width: 46px; height: 46px; font-size: 1.1rem; flex-shrink: 0;">
                ${person.name.charAt(0).toUpperCase()}
              </span>
              <div class="menu-copy">
                <strong>${person.name}</strong>
                <span>+91 ${person.phone} • ${shortAddr(person.address)}</span>
              </div>
              <span class="text-btn">Pay &gt;</span>
            </button>
          `
          )
          .join("")
      : `<p class="empty-msg">No saved contact matches "${filterQuery}". Enter a 10-digit mobile number above to pay directly.</p>`;
  }
}

function renderBankAccounts() {
  const listEl = document.getElementById("bank-accounts-list");
  const paySelect = document.getElementById("select-pay-bank");
  const selfFrom = document.getElementById("self-from-bank");
  const selfTo = document.getElementById("self-to-bank");
  const homePrimaryLabel = document.getElementById("home-primary-bank-label");
  const profileStatBanks = document.getElementById("profile-stat-banks");

  const primaryBank = state.bankAccounts.find((b) => b.primary) || state.bankAccounts[0];
  if (homePrimaryLabel && primaryBank) {
    homePrimaryLabel.textContent = `${primaryBank.shortCode} ••${primaryBank.last4} (Primary)`;
  }
  if (profileStatBanks) {
    profileStatBanks.textContent = `${state.bankAccounts.length} Bank Account${state.bankAccounts.length === 1 ? "" : "s"}`;
  }

  if (listEl) {
    listEl.innerHTML = state.bankAccounts
      .map(
        (bank) => `
        <div class="bank-row-card">
          <div style="display: flex; align-items: center; gap: 12px;">
            <div class="bank-logo-box">${bank.shortCode}</div>
            <div>
              <strong>${bank.bankName} ${bank.last4}</strong>
              <div class="small-label">${bank.accountType} ${bank.primary ? '<span class="primary-pill">Primary</span>' : ""}</div>
            </div>
          </div>
          <div class="row-gap">
            ${
              !bank.primary
                ? `<button type="button" class="btn btn-light btn-sm" data-set-primary-bank="${bank.id}">Set Primary</button>`
                : ""
            }
            ${
              state.bankAccounts.length > 1
                ? `<button type="button" class="round-icon-btn" data-remove-bank="${bank.id}" title="Remove account"><i data-lucide="trash-2"></i></button>`
                : ""
            }
          </div>
        </div>
      `
      )
      .join("");
  }

  const optionsHtml = state.bankAccounts
    .map(
      (b) =>
        `<option value="${b.bankName} ••${b.last4}">${b.bankName} ••${b.last4}${b.primary ? " (Primary)" : ""}</option>`
    )
    .join("");

  if (paySelect) paySelect.innerHTML = optionsHtml;
  if (selfFrom) selfFrom.innerHTML = optionsHtml;
  if (selfTo) {
    selfTo.innerHTML = optionsHtml;
    if (state.bankAccounts.length > 1) selfTo.selectedIndex = 1;
  }

  if (window.lucide) window.lucide.createIcons();
}

async function connectMetaMask() {
  if (!window.ethereum) {
    showToast("MetaMask not detected — you can still test everything in Demo Mode.");
    return;
  }

  try {
    const connection = await connectWallet();
    state.walletAddress = connection.address;
    state.chainId = connection.chainId;
    state.demoMode = false;
    await Promise.allSettled([refreshOnchainState(), loadBackendState()]);
    updateAllUI();
    showToast(`Wallet connected: ${shortAddr(state.walletAddress)}`);
  } catch (err) {
    showToast(err?.message || "Wallet connection cancelled.");
  }
}

async function refreshOnchainState() {
  if (!state.walletAddress || state.demoMode) return;
  const [balance, frozen] = await Promise.all([
    getMockUsdcBalance(state.walletAddress), isOutgoingFrozen(state.walletAddress),
  ]);
  state.balance = Number(balance.formatted);
  state.frozen = Boolean(frozen);
}

async function loadBackendState() {
  if (!state.walletAddress || state.demoMode) return;
  try {
    const [transactions, escrowMetadata, guardians, profile, settings] = await Promise.all([
      apiClient.getTransactions(state.walletAddress), apiClient.getEscrows(state.walletAddress),
      apiClient.getGuardians(state.walletAddress), apiClient.getUser(state.walletAddress).catch(() => null),
      apiClient.getUserSettings(state.walletAddress),
    ]);
    const saved = new Map(transactions.map((row) => [row.transaction_hash, row]));
    state.transactions = transactions.map((row) => ({ recipient: row.recipient_wallet,
      amount: Number(row.amount), riskLevel: row.risk_level, riskScore: row.risk_score,
      status: row.status, timestamp: Date.parse(row.created_at), hash: row.transaction_hash,
      escrowId: row.escrow_id, transactionDbId: row.id }));
    state.escrows = await Promise.all(escrowMetadata.map(async (row) => {
      const chainRecord = await getEscrow(row.escrow_id);
      const tx = saved.get(row.transaction_hash);
      return { id: String(row.escrow_id), recipient: chainRecord.recipient, amount: Number(chainRecord.amountFormatted),
        unlockTimestamp: chainRecord.releaseAt, requiresGuardian: chainRecord.requiresGuardian,
        guardianApproved: chainRecord.guardianApproved, status: chainRecord.status === "PENDING" ? "Pending" : chainRecord.status === "RELEASED" ? "Released" : "Cancelled",
        transactionHash: row.transaction_hash, transactionDbId: row.id, sender: chainRecord.sender, recipientName: tx?.recipient_name };
    }));
    state.guardianAddress = guardians[0]?.guardian_wallet || "";
    if (profile) {
      state.displayName = profile.display_name || state.displayName;
      state.phoneNumber = profile.phone_number || state.phoneNumber;
    }
    if (settings) {
      state.voiceAlertsEnabled = settings.voice_alerts_enabled;
      localStorage.setItem("safepay_voice_lang", settings.preferred_language);
      if (activeVoiceController) {
        activeVoiceController.setLanguage(settings.preferred_language);
        if (activeVoiceController.muted === settings.voice_alerts_enabled) activeVoiceController.toggleMute();
      }
    }
    persistLocalState();
  } catch (error) {
    showToast(`Could not load account history/settings: ${error.message}`);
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
  const profilePhone = document.getElementById("profile-phone-display");
  const profileWallet = document.getElementById("profile-wallet-full");
  const profileBal = document.getElementById("profile-stat-balance");

  if (walletBtnText) walletBtnText.textContent = state.walletAddress ? shortAddr(state.walletAddress) : "Connect Wallet";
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
  if (profilePhone) profilePhone.textContent = state.phoneNumber || "+91 98765 43210";
  if (profileWallet) profileWallet.textContent = state.walletAddress || "Not connected yet";
  if (profileBal) profileBal.textContent = `${state.balance.toFixed(2)} USDC`;

  renderBankAccounts();
  renderKillSwitchUI();
  renderGuardianUI();
  renderEscrowList();
  renderHistory();
}

function renderKillSwitchUI() {
  const tileIcon = document.getElementById("killswitch-tile-icon");
  const tileLabel = document.getElementById("grid-killswitch-label");
  const profileSub = document.getElementById("profile-killswitch-sub");

  if (state.frozen) {
    tileIcon?.classList.add("tile-frozen");
    if (tileLabel) tileLabel.textContent = "Unfreeze Pay";
    if (profileSub) profileSub.textContent = "FROZEN — All outgoing payments are currently blocked";
  } else {
    tileIcon?.classList.remove("tile-frozen");
    if (tileLabel) tileLabel.textContent = "Freeze Pay";
    if (profileSub) profileSub.textContent = "Currently UNFROZEN — Tap to freeze all outgoing payments";
  }
}

function renderGuardianUI() {
  const activeDisplay = document.getElementById("guardian-active-display");
  if (activeDisplay) activeDisplay.textContent = state.guardianAddress || "Not set yet";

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
      const isSender = state.walletAddress?.toLowerCase() === esc.sender?.toLowerCase();
      const isRecipient = state.walletAddress?.toLowerCase() === esc.recipient?.toLowerCase();
      const canRelease = isPending && isRecipient && remaining === 0 && (!esc.requiresGuardian || esc.guardianApproved);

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
          <p class="small-label">From: ${esc.bankLabel || "Primary Account"}</p>
          ${
            isPending
              ? `<div class="action-pair">
                  ${isSender ? `<button type="button" class="btn btn-danger btn-sm" data-cancel-escrow="${esc.id}">Cancel &amp; Get Money Back</button>` : ""}
                  ${isRecipient ? `<button type="button" class="btn btn-light btn-sm" data-release-escrow="${esc.id}" ${canRelease ? "" : "disabled"}>${canRelease ? "Release Now" : "Locked"}</button>` : ""}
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
            <td><strong>${Number(tx.amount).toFixed(2)}</strong> USDC<br/><span class="small-label">${tx.bankLabel || "SBI ••1466"}</span></td>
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
              <div class="small-label">${tx.status} • ${tx.bankLabel || "Primary Bank"}</div>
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
  const faucetLabel = document.querySelector("#btn-pill-faucet span");
  if (faucetLabel) faucetLabel.textContent = "Claim 1,000 Free Test USDC";

  const voice = new VoiceAlertController({ onNotify: showToast });
  activeVoiceController = voice;

  const savedUserRaw = localStorage.getItem("safepay_user_session");
  if (savedUserRaw) {
    try {
      const session = JSON.parse(savedUserRaw);
      if (session?.displayName) state.displayName = session.displayName;
      if (session?.phoneNumber) state.phoneNumber = session.phoneNumber;
      if (session?.walletAddress) state.walletAddress = session.walletAddress;
      state.demoMode = session?.mode === "demo";
      state.chainId = session?.chainId || null;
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
    isDemoMode: () => state.demoMode,
  });

  document.querySelectorAll("[data-goto]").forEach((btn) =>
    btn.addEventListener("click", () => switchView(btn.dataset.goto))
  );
  document.getElementById("btn-profile-avatar")?.addEventListener("click", () => switchView("profile"));
  document.getElementById("btn-connect-wallet")?.addEventListener("click", connectMetaMask);

  renderPeopleAndContacts();
  document.getElementById("search-people-input")?.addEventListener("input", (e) => {
    renderPeopleAndContacts(e.target.value);
  });
  document.body.addEventListener("click", (e) => {
    const payBtn = e.target.closest("[data-pay-address]");
    if (payBtn) {
      openSendWithRecipient({
        name: payBtn.dataset.payName || "",
        address: payBtn.dataset.payAddress || "",
      });
      showToast(`Selected ${payBtn.dataset.payName}. Enter amount and tap Check Safety.`);
    }
  });

  document.getElementById("btn-start-camera")?.addEventListener("click", startQrCamera);
  document.getElementById("btn-stop-camera")?.addEventListener("click", stopQrCamera);
  document.getElementById("btn-parse-qr")?.addEventListener("click", () => {
    const raw = document.getElementById("input-qr-manual")?.value || "";
    const parsed = parseQrPayload(raw);
    if (!parsed) {
      return showToast("Could not find a valid 0x wallet address in that QR text.");
    }
    openSendWithRecipient(parsed);
    showToast(`QR loaded for ${shortAddr(parsed.address)}`);
  });
  document.querySelectorAll("[data-qr-addr]").forEach((btn) =>
    btn.addEventListener("click", () => {
      openSendWithRecipient({
        name: btn.dataset.qrName || "Merchant",
        address: btn.dataset.qrAddr || "",
      });
      showToast(`Scanned QR: ${btn.dataset.qrName}`);
    })
  );

  // Unified Phone Number & Contact Lookup
  const phoneInput = document.getElementById("input-mobile-number");
  const matchCard = document.getElementById("phone-match-card");
  const matchName = document.getElementById("phone-match-name");
  const matchWallet = document.getElementById("phone-match-wallet");

  async function lookupPhoneOrContact(rawInput) {
    const trimmed = (rawInput || "").trim();
    renderPeopleAndContacts(trimmed);

    const digits = trimmed.replace(/\D/g, "").slice(-10);
    if (digits.length === 10) {
      const found = DEFAULT_CONTACTS.find((c) => c.phone === digits);
      let contact = found || null;
      if (!contact && !state.demoMode) {
        const matches = await apiClient.lookupUsers(digits);
        const registered = matches.find((person) => (person.phone_number || "").replace(/\D/g, "").slice(-10) === digits);
        if (registered) contact = { name: registered.display_name || `+91 ${digits}`, phone: digits, address: registered.wallet_address };
      }
      if (!contact) { matchCard?.classList.add("hidden"); return null; }
      if (matchCard && matchName && matchWallet) {
        matchName.textContent = contact.name;
        matchWallet.textContent = contact.address;
        matchCard.classList.remove("hidden");
      }
      return contact;
    }

    const nameMatch = trimmed.length >= 2
      ? DEFAULT_CONTACTS.find((c) => c.name.toLowerCase().includes(trimmed.toLowerCase()))
      : null;

    if (nameMatch && matchCard && matchName && matchWallet) {
      matchName.textContent = `${nameMatch.name} (+91 ${nameMatch.phone})`;
      matchWallet.textContent = nameMatch.address;
      matchCard.classList.remove("hidden");
      return nameMatch;
    }

    if (trimmed.length >= 2 && !state.demoMode) {
      const matches = await apiClient.lookupUsers(trimmed);
      if (matches[0] && matchCard && matchName && matchWallet) {
        matchName.textContent = matches[0].display_name || matches[0].wallet_address;
        matchWallet.textContent = matches[0].wallet_address;
        matchCard.classList.remove("hidden");
        return { name: matches[0].display_name || "SafePay user", address: matches[0].wallet_address };
      }
    }

    matchCard?.classList.add("hidden");
    return null;
  }

  phoneInput?.addEventListener("input", (e) => { lookupPhoneOrContact(e.target.value).catch((error) => showToast(`Contact lookup failed: ${error.message}`)); });
  document.getElementById("phone-lookup-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const resolved = await lookupPhoneOrContact(phoneInput?.value || "");
    if (!resolved) {
      return showToast("Enter a 10-digit mobile number or tap a contact below.");
    }
    openSendWithRecipient(resolved);
    showToast(`Paying ${resolved.name}`);
  });

  document.getElementById("add-bank-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const bankName = document.getElementById("select-bank-name").value;
    const last4 = document.getElementById("input-bank-last4").value.trim();
    const accountType = document.getElementById("select-bank-type").value;

    if (!/^\d{4}$/.test(last4)) {
      return showToast("Enter the last 4 digits of your account number.");
    }

    const shortCode = bankName
      .split(" ")
      .map((w) => w[0])
      .join("")
      .slice(0, 4)
      .toUpperCase();

    state.bankAccounts.push({
      id: `bank_${Date.now()}`,
      bankName,
      shortCode,
      last4,
      accountType,
      primary: state.bankAccounts.length === 0,
    });
    persistLocalState();
    renderBankAccounts();
    document.getElementById("input-bank-last4").value = "";
    showToast(`${bankName} ••${last4} added!`);
  });

  document.getElementById("bank-accounts-list")?.addEventListener("click", (e) => {
    const primaryId = e.target.closest("[data-set-primary-bank]")?.dataset.setPrimaryBank;
    if (primaryId) {
      state.bankAccounts.forEach((b) => {
        b.primary = b.id === primaryId;
      });
      persistLocalState();
      renderBankAccounts();
      showToast("Primary bank account updated.");
    }

    const removeId = e.target.closest("[data-remove-bank]")?.dataset.removeBank;
    if (removeId && state.bankAccounts.length > 1) {
      state.bankAccounts = state.bankAccounts.filter((b) => b.id !== removeId);
      if (!state.bankAccounts.some((b) => b.primary)) {
        state.bankAccounts[0].primary = true;
      }
      persistLocalState();
      renderBankAccounts();
      showToast("Bank account removed.");
    }
  });

  document.getElementById("self-transfer-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const fromBank = document.getElementById("self-from-bank").value;
    const toBank = document.getElementById("self-to-bank").value;
    const amount = Number(document.getElementById("self-amount").value);

    if (fromBank === toBank) {
      return showToast("Please pick two different bank accounts for self transfer.");
    }
    if (!Number.isFinite(amount) || amount <= 0) {
      return showToast("Enter a valid transfer amount.");
    }

    const txHash = `0x${crypto.randomUUID().replaceAll("-", "")}${crypto.randomUUID().replaceAll("-", "").slice(0, 32)}`;
    state.transactions.unshift({
      recipient: state.walletAddress || "0xSelf0000000000000000000000000000000084532",
      recipientName: `Self Transfer → ${toBank}`,
      bankLabel: `From ${fromBank}`,
      amount,
      riskLevel: "LOW",
      riskScore: 5,
      status: "Self Transfer Complete",
      timestamp: Date.now(),
      hash: txHash,
    });
    persistLocalState();
    updateAllUI();
    switchView("history");
    showToast(`Transferred ${amount.toFixed(2)} MockUSDC from ${fromBank} to ${toBank}.`);
  });

  const onLangChange = async (e) => {
    voice.setLanguage(e.target.value);
    if (state.walletAddress && !state.demoMode) {
      try { await apiClient.updateUserSettings(state.walletAddress, { preferred_language: e.target.value, voice_alerts_enabled: state.voiceAlertsEnabled }); }
      catch (error) { showToast(`Language preference was not synced: ${error.message}`); }
    }
  };
  document.getElementById("voice-lang-select")?.addEventListener("change", onLangChange);
  document.getElementById("profile-lang-select")?.addEventListener("change", onLangChange);
  document.getElementById("btn-voice-mute")?.addEventListener("click", () => {
    const muted = voice.toggleMute();
    state.voiceAlertsEnabled = !muted;
    if (state.walletAddress && !state.demoMode) apiClient.updateUserSettings(state.walletAddress, { preferred_language: voice.lang, voice_alerts_enabled: !muted }).catch((error) => showToast(`Voice setting was not synced: ${error.message}`));
    showToast(muted ? "Voice alerts muted." : "Voice alerts turned on.");
  });
  document.getElementById("btn-replay-voice")?.addEventListener("click", () => riskController.replayLastVoice());

  document.getElementById("btn-pill-faucet")?.addEventListener("click", () => {
    if (state.demoMode) return showToast("Faucet is unavailable in Demo Mode. Connect a wallet to claim on-chain test tokens.");
    if (!state.walletAddress) return showToast("Connect your wallet before claiming test MockUSDC.");
    claimFaucet().then(async () => {
      await refreshOnchainState(); updateAllUI(); showToast("MockUSDC faucet claim confirmed.");
    }).catch((error) => showToast(`Faucet claim failed: ${error.message}`));
  });

  const copyAddress = () => {
    if (!state.walletAddress) return showToast("Connect your wallet or sign in first.");
    navigator.clipboard.writeText(state.walletAddress);
    showToast("Wallet address copied!");
  };
  document.getElementById("btn-pill-copy-wallet")?.addEventListener("click", copyAddress);
  document.getElementById("btn-modal-copy")?.addEventListener("click", copyAddress);

  const receiveModal = document.getElementById("receive-modal");
  document.getElementById("btn-profile-receive")?.addEventListener("click", () => receiveModal?.classList.remove("hidden"));
  document.getElementById("btn-close-receive")?.addEventListener("click", () => receiveModal?.classList.add("hidden"));

  const toggleKillSwitch = async () => {
    if (state.demoMode || !state.walletAddress) return showToast("Connect a wallet to change the on-chain payment freeze.");
    try {
      if (state.frozen) await unfreezeOutgoing(); else await freezeOutgoing();
      await refreshOnchainState(); renderKillSwitchUI();
      if (state.frozen) voice.speakKey("killSwitchActive");
      showToast(state.frozen ? "Emergency payment freeze confirmed on chain." : "Outgoing payments unfrozen on chain.");
    } catch (error) { showToast(`Freeze update failed: ${error.message}`); }
  };
  document.getElementById("btn-grid-killswitch")?.addEventListener("click", toggleKillSwitch);
  document.getElementById("btn-profile-killswitch")?.addEventListener("click", toggleKillSwitch);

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

  document.getElementById("btn-continue-payment")?.addEventListener("click", async () => {
    if (state.frozen) {
      voice.speakKey("killSwitchActive");
      return showToast("Blocked: Emergency Kill Switch is ON. Unfreeze payments first.");
    }
    const analysis = riskController.latestAnalysis;
    const payload = riskController.latestPayload;
    if (!analysis || !payload) return showToast("Tap 'Check Safety Before Paying' first.");

    if (state.demoMode || !state.walletAddress) return showToast("Connect a wallet to create a real SafeEscrow transaction.");
    try {
      await refreshOnchainState();
      if (payload.amount > state.balance) return showToast("Not enough MockUSDC. Claim test tokens from the faucet first.");
      const guardianAddress = state.guardianAddress;
      if (analysis.requires_guardian && !guardianAddress) return showToast("Add a trusted guardian before creating this critical escrow.");
      if (analysis.requires_guardian && (await getTrustedGuardian(state.walletAddress)).toLowerCase() !== guardianAddress.toLowerCase()) await setTrustedGuardian(guardianAddress);
      await approveSafeEscrow(payload.amount);
      const chainEscrow = await createEscrow(payload.recipient_wallet, payload.amount, { requiresGuardian: Boolean(analysis.requires_guardian) });
      if (chainEscrow.escrowId == null) throw new Error("Escrow transaction confirmed but EscrowCreated event was not found.");
      const escrowId = Number(chainEscrow.escrowId);
      const txBody = { sender_wallet: state.walletAddress, recipient_wallet: payload.recipient_wallet,
        amount: String(payload.amount), risk_score: analysis.risk_score, risk_level: analysis.risk_level,
        transaction_hash: chainEscrow.transactionHash, escrow_id: escrowId, status: "PENDING" };
      let recorded = null;
      try { recorded = await apiClient.recordEscrow(txBody); }
      catch (error) { showToast(`Escrow is confirmed on chain, but history sync failed: ${error.message}`); }
      state.escrows.unshift({ id: String(escrowId), sender: state.walletAddress, recipient: payload.recipient_wallet, recipientName: payload.recipient_name,
        bankLabel: document.getElementById("select-pay-bank")?.value || "Primary Account", amount: payload.amount,
        unlockTimestamp: chainEscrow.releaseAt, requiresGuardian: Boolean(analysis.requires_guardian), guardianApproved: !analysis.requires_guardian,
        status: "Pending", transactionHash: chainEscrow.transactionHash, transactionDbId: recorded?.id });
      state.transactions.unshift({ recipient: payload.recipient_wallet, recipientName: payload.recipient_name, amount: payload.amount,
        riskLevel: analysis.risk_level, riskScore: analysis.risk_score, status: "PENDING", timestamp: Date.now(),
        hash: chainEscrow.transactionHash, escrowId, transactionDbId: recorded?.id });
      persistLocalState(); await refreshOnchainState(); updateAllUI();
      voice.speakKey("escrowLocked"); switchView("escrow");
      showToast(`Escrow ${escrowId} confirmed. Funds unlock at ${new Date(chainEscrow.releaseAt * 1000).toLocaleTimeString()}.`);
    } catch (error) { showToast(`Payment could not be completed: ${error.message}`); }
  });

  document.body.addEventListener("click", (e) => {
    const cancelId = e.target.closest("[data-cancel-escrow]")?.dataset.cancelEscrow;
    if (cancelId) {
      const esc = state.escrows.find((item) => item.id === cancelId);
      if (esc && esc.status === "Pending") (async () => { try {
        await cancelAndReclaim(esc.id);
        esc.status = "Cancelled";
        const tx = state.transactions.find((t) => String(t.escrowId) === String(esc.id));
        if (tx) {
          tx.status = "CANCELLED";
          if (tx.transactionDbId) try { await apiClient.updateTransaction(tx.transactionDbId, { status: "CANCELLED" }); }
          catch (error) { showToast(`Escrow cancelled on chain; status sync failed: ${error.message}`); }
        }
        await refreshOnchainState(); persistLocalState();
        updateAllUI();
        showToast(`Escrow ${esc.id} cancelled and funds reclaimed.`);
      } catch (error) { showToast(`Cancel failed: ${error.message}`); } })();
    }

    const releaseId = e.target.closest("[data-release-escrow]")?.dataset.releaseEscrow;
    if (releaseId) {
      const esc = state.escrows.find((item) => item.id === releaseId);
      if (esc && esc.status === "Pending") (async () => { try {
        await releaseEscrow(esc.id);
        esc.status = "Released";
        const tx = state.transactions.find((t) => String(t.escrowId) === String(esc.id));
        if (tx) {
          tx.status = "RELEASED";
          if (tx.transactionDbId) try { await apiClient.updateTransaction(tx.transactionDbId, { status: "RELEASED" }); }
          catch (error) { showToast(`Escrow released on chain; status sync failed: ${error.message}`); }
        }
        persistLocalState();
        updateAllUI();
        showToast("Escrow released to recipient.");
      } catch (error) { showToast(`Release failed (connect recipient wallet): ${error.message}`); } })();
    }

    const approveId = e.target.closest("[data-approve-escrow]")?.dataset.approveEscrow;
    if (approveId) {
      const esc = state.escrows.find((item) => item.id === approveId);
      if (esc) (async () => { try {
        const receipt = await approveEscrowByGuardian(esc.id);
        try { await apiClient.requestGuardianApproval({ sender_wallet: esc.sender || state.walletAddress,
          guardian_wallet: state.walletAddress, escrow_id: Number(esc.id), transaction_hash: receipt.hash }); }
        catch (error) { showToast(`Guardian approval confirmed on chain; backend sync failed: ${error.message}`); }
        esc.guardianApproved = true;
        persistLocalState();
        updateAllUI();
        showToast("Trusted Guardian approved this payment.");
      } catch (error) { showToast(`Guardian approval failed (connect guardian wallet): ${error.message}`); } })();
    }
  });

  document.getElementById("guardian-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const addr = document.getElementById("input-guardian-address").value.trim();
    if (!isValidEthereumAddress(addr)) {
      return showToast("Please enter a valid 0x guardian wallet address.");
    }
    if (state.demoMode || !state.walletAddress) return showToast("Connect a wallet to register an on-chain guardian.");
    (async () => { try {
      await setTrustedGuardian(addr);
      await apiClient.addGuardian({ sender_wallet: state.walletAddress, guardian_wallet: addr });
      state.guardianAddress = addr; persistLocalState(); renderGuardianUI(); showToast("Trusted Guardian registered on chain and saved to your profile.");
    } catch (error) { showToast(`Could not save guardian: ${error.message}`); } })();
  });

  document.getElementById("history-filter-risk")?.addEventListener("change", renderHistory);

  setInterval(renderEscrowList, 1000);
  updateAllUI();
  if (state.walletAddress && !state.demoMode && window.ethereum) {
    window.ethereum.request({ method: "eth_accounts" }).then(async (accounts) => {
      if (!accounts?.some((account) => account.toLowerCase() === state.walletAddress.toLowerCase())) return;
      const connection = await connectWallet();
      state.chainId = connection.chainId;
      await Promise.allSettled([refreshOnchainState(), loadBackendState()]); updateAllUI();
    }).catch((error) => showToast(`Wallet state could not be restored: ${error.message}`));
    window.ethereum.on?.("accountsChanged", (accounts) => {
      if (!accounts?.length) { state.walletAddress = null; state.balance = 0; updateAllUI(); return; }
      state.walletAddress = accounts[0];
      Promise.allSettled([refreshOnchainState(), loadBackendState()]).then(updateAllUI);
    });
    window.ethereum.on?.("chainChanged", () => {
      refreshOnchainState().then(updateAllUI).catch((error) => showToast(`On-chain state unavailable: ${error.message}`));
    });
  }
});
