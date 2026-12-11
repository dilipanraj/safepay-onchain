/**
 * Web3 MetaMask Sign-In & UPI-Style Profile Onboarding for SafePay Onchain.
 */

const BASE_SEPOLIA_CHAIN_ID_HEX = "0x14a34"; // 84532
const API_BASE_URL = "http://127.0.0.1:8000";
const SESSION_KEY = "safepay_user_session";

function utf8ToHex(str) {
  const bytes = new TextEncoder().encode(str);
  return "0x" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function shortAddr(addr) {
  if (!addr || addr.length < 10) return addr || "";
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function setBanner(message, type = "info") {
  const banner = document.getElementById("login-status-banner");
  if (!banner) return;
  banner.textContent = message;
  banner.className = `alert-box ${type === "error" ? "error" : type === "success" ? "success" : ""}`;
  banner.classList.remove("hidden");
}

async function syncUserWithBackend({ walletAddress, displayName, preferredLanguage }) {
  try {
    const response = await fetch(`${API_BASE_URL}/api/users`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        wallet_address: walletAddress,
        display_name: displayName,
        preferred_language: preferredLanguage,
      }),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

function saveSessionAndRedirect(sessionData) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(sessionData));
  localStorage.setItem("safepay_voice_lang", sessionData.preferredLanguage || "en");
  window.location.href = "./index.html";
}

async function handleMetaMaskLogin() {
  const nameInput = document.getElementById("input-login-name");
  const phoneInput = document.getElementById("input-login-phone");
  const langSelect = document.getElementById("select-login-lang");
  const loginBtn = document.getElementById("btn-metamask-login");

  const displayName = (nameInput?.value || "").trim() || "SafePay User";
  const phoneNumber = (phoneInput?.value || "").trim() || "+91 98765 43210";
  const preferredLanguage = langSelect?.value || "en";

  if (!window.ethereum) {
    setBanner("MetaMask not found in this browser. Tap 'Continue in Testnet Demo Mode' below.", "error");
    return;
  }

  try {
    if (loginBtn) loginBtn.disabled = true;
    setBanner("Opening MetaMask to connect your wallet...");

    const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    const walletAddress = accounts[0];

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

    setBanner("Please click 'Sign' in MetaMask (free verification, 0 ETH)...");
    const challenge = [
      "SafePay Onchain — Safe Sign-In",
      `Name: ${displayName}`,
      `Wallet: ${walletAddress}`,
      "Network: Base Sepolia Testnet (84532)",
      `Time: ${new Date().toISOString()}`,
    ].join("\n");

    const signature = await window.ethereum.request({
      method: "personal_sign",
      params: [utf8ToHex(challenge), walletAddress],
    });

    await syncUserWithBackend({ walletAddress, displayName, preferredLanguage });

    setBanner("Signed in! Opening SafePay...", "success");
    saveSessionAndRedirect({
      walletAddress,
      displayName,
      phoneNumber,
      preferredLanguage,
      signature,
      mode: "wallet",
      loggedInAt: Date.now(),
    });
  } catch (err) {
    setBanner(err?.message || "Wallet sign-in cancelled.", "error");
  } finally {
    if (loginBtn) loginBtn.disabled = false;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  if (window.lucide) window.lucide.createIcons();

  const rawSession = localStorage.getItem(SESSION_KEY);
  if (rawSession) {
    try {
      const existing = JSON.parse(rawSession);
      const box = document.getElementById("saved-session-box");
      const label = document.getElementById("saved-session-label");
      if (box && label && existing?.displayName) {
        label.textContent = `${existing.displayName} (${shortAddr(existing.walletAddress)})`;
        box.class