import { createApiClient } from "./api.js";
import { VoiceAlertController } from "./voice.js";
import { RiskAnalysisController, isValidEthereumAddress } from "./risk.js";

const BASE_SEPOLIA_CHAIN_ID_HEX = "0x14a34"; // 84532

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
  balance: 0,
  frozen: false,
  guardianAddress: localStorage.getItem("safepay_guardian") || "",
  bankAccounts: JSON.parse(localStorage.getItem("safepay_banks") || "null") || DEFAULT_BANKS,
  escrows: JSON.parse(localStorage.getItem("safepay_escrows") || "[]"),
  transactions: JSON.parse(localStorage.getItem("safepay_transactions") || "[]"),
  cameraStream: null,
  qrScanTimer: null,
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
          <p class="small-label">From: ${esc.bankLabel || "Primary Account"}</p>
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

  const apiClient = typeof createApiClient === "function" ? createApiClient() : null;
  const voice = new VoiceAlertController({ onNotify: showToast });

  const savedUserRaw = localStorage.getItem("safepay_user_session");
  if (savedUserRaw) {
    try {
      const session = JSON.parse(savedUserRaw);
      if (session?.displayName) state.displayName = session.displayName;
      if (session?.phoneNumber) state.phoneNumber = session.phoneNumber;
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

  function lookupPhoneOrContact(rawInput) {
    const trimmed = (rawInput || "").trim();
    renderPeopleAndContacts(trimmed);

    const digits = trimmed.replace(/\D/g, "").slice(-10);
    if (digits.length === 10) {
      const found = DEFAULT_CONTACTS.find((c) => c.phone === digits);
      const contact = found || {
        name: `Mobile +91 ${digits}`,
        address: `0x${digits.padEnd(40, "0")}`,
      };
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

    matchCard?.classList.add("hidden");
    return null;
  }

  phoneInput?.addEventListener("input", (e) => lookupPhoneOrContact(e.target.value));
  document.getElementById("phone-lookup-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const resolved = lookupPhoneOrContact(phoneInput?.value || "");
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

  const onLangChange = (e) => voice.setLanguage(e.target.value);
  document.getElementById("voice-lang-select")?.addEventListener("change", onLangChange);
  document.getElementById("profile-lang-select")?.addEventListener("change", onLangChange);
  document.getElementById("btn-voice-mute")?.addEventListener("click", () => {
    const muted = voice.toggleMute();
    showToast(muted ? "Voice alerts muted." : "Voice alerts turned on.");
  });
  document.getElementById("btn-replay-voice")?.addEventListener("click", () => riskController.replayLastVoice());

  document.getElementById("btn-pill-faucet")?.addEventListener("click", () => {
    state.balance += 500;
    updateAllUI();
    showToast("+500.00 free synthetic MockUSDC added (testnet only).");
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

    const selectedBank = document.getElementById("select-pay-bank")?.value || "SBI ••1466";
    state.balance -= payload.amount;
    const txHash = `0x${crypto.randomUUID().replaceAll("-", "")}${crypto.randomUUID().replaceAll("-", "").slice(0, 32)}`;

    if (analysis.requires_escrow) {
      state.escrows.unshift({
        id: `esc_${Date.now()}`,
        recipient: payload.recipient_address,
        recipientName: payload.recipient_name,
        bankLabel: selectedBank,
        amount: payload.amount,
        unlockTimestamp: Math.floor(Date.now() / 1000) + 90,
        requiresGuardian: Boolean(analysis.requires_guardian),
        guardianApproved: false,
        status: "Pending",
      });
      state.transactions.unshift({
        recipient: payload.recipient_address,
        recipientName: payload.recipient_name,
        bankLabel: selectedBank,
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
        bankLabel: selectedBank,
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