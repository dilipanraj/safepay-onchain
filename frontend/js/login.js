/** Safe wallet sign-in and explicit local demo mode. */
import { createApiClient } from "./api.js";

const SESSION_KEY = "safepay_user_session";
const api = createApiClient();
const NETWORKS = {
  84532: { chainId: "0x14a34", name: "Base Sepolia", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["https://sepolia.base.org"], blockExplorerUrls: ["https://sepolia.basescan.org"] },
  31337: { chainId: "0x7a69", name: "Hardhat Local", nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 }, rpcUrls: ["http://127.0.0.1:8545"] },
};

function setBanner(message, type = "info") {
  const banner = document.getElementById("login-status-banner");
  if (!banner) return;
  banner.textContent = message;
  banner.className = `alert-box ${type === "error" ? "error" : type === "success" ? "success" : ""}`;
  banner.classList.remove("hidden");
}

function shortAddr(address) {
  return address && address.length >= 10 ? `${address.slice(0, 6)}...${address.slice(-4)}` : address || "Demo Mode";
}

function saveSessionAndRedirect(data) {
  localStorage.setItem(SESSION_KEY, JSON.stringify(data));
  localStorage.setItem("safepay_voice_lang", data.preferredLanguage || "en");
  window.location.href = "./index.html";
}

async function syncUserWithBackend({ walletAddress, displayName, phoneNumber, preferredLanguage }) {
  return api.createUser({
    wallet_address: walletAddress,
    display_name: displayName,
    phone_number: phoneNumber || null,
    preferred_language: preferredLanguage,
  });
}

async function switchToSupportedNetwork() {
  const injected = window.ethereum;
  const current = Number(BigInt(await injected.request({ method: "eth_chainId" })));
  if (NETWORKS[current]) return current;
  const selected = Number(localStorage.getItem("safepay_chain_id") || 84532);
  const config = NETWORKS[selected] || NETWORKS[84532];
  try {
    await injected.request({ method: "wallet_switchEthereumChain", params: [{ chainId: config.chainId }] });
  } catch (error) {
    if (error?.code !== 4902) throw error;
    await injected.request({ method: "wallet_addEthereumChain", params: [config] });
    await injected.request({ method: "wallet_switchEthereumChain", params: [{ chainId: config.chainId }] });
  }
  const verified = Number(BigInt(await injected.request({ method: "eth_chainId" })));
  if (verified !== selected) throw new Error(`Wallet remained on chain ${verified}; expected ${selected}.`);
  return verified;
}

async function handleMetaMaskLogin() {
  const displayName = document.getElementById("input-login-name")?.value.trim() || "SafePay User";
  const phoneNumber = document.getElementById("input-login-phone")?.value.trim() || "";
  const preferredLanguage = document.getElementById("select-login-lang")?.value || "en";
  const button = document.getElementById("btn-metamask-login");
  if (!window.ethereum) return setBanner("MetaMask was not found. Use Continue in Testnet Demo Mode to continue without a wallet.", "error");
  button.disabled = true;
  try {
    setBanner("Connect your wallet and select a supported SafePay network...");
    const accounts = await window.ethereum.request({ method: "eth_requestAccounts" });
    if (!accounts?.[0]) throw new Error("No wallet account was selected.");
    const chainId = await switchToSupportedNetwork();
    const challenge = `SafePay Onchain Sign-In\nName: ${displayName}\nWallet: ${accounts[0]}\nChain: ${chainId}\nTime: ${new Date().toISOString()}`;
    const bytes = new TextEncoder().encode(challenge);
    const hex = `0x${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
    const signature = await window.ethereum.request({ method: "personal_sign", params: [hex, accounts[0]] });
    setBanner("Creating your profile with SafePay...");
    try {
      await syncUserWithBackend({ walletAddress: accounts[0], displayName, phoneNumber, preferredLanguage });
    } catch (error) {
      throw new Error(`Profile could not be saved to the backend (${error.message}). Sign-in was not completed. You can explicitly choose Demo Mode instead.`);
    }
    setBanner("Signed in. Opening SafePay...", "success");
    saveSessionAndRedirect({ walletAddress: accounts[0], displayName, phoneNumber, preferredLanguage, signature, chainId, mode: "wallet", loggedInAt: Date.now() });
  } catch (error) {
    setBanner(error?.message || "Wallet sign-in was cancelled.", "error");
  } finally {
    button.disabled = false;
  }
}

function handleDemoLogin(event) {
  event?.preventDefault();
  const displayName = document.getElementById("input-login-name")?.value.trim() || "SafePay User";
  const phoneNumber = document.getElementById("input-login-phone")?.value.trim() || "";
  const preferredLanguage = document.getElementById("select-login-lang")?.value || "en";
  saveSessionAndRedirect({ displayName, phoneNumber, preferredLanguage, mode: "demo", loggedInAt: Date.now() });
}

document.addEventListener("DOMContentLoaded", () => {
  window.lucide?.createIcons();
  const box = document.getElementById("saved-session-box");
  const label = document.getElementById("saved-session-label");
  const form = document.getElementById("login-profile-form");
  try {
    const existing = JSON.parse(localStorage.getItem(SESSION_KEY) || "null");
    if (existing?.displayName && box && label) {
      label.textContent = `${existing.displayName} (${shortAddr(existing.walletAddress)})`;
      box.classList.remove("hidden");
      document.getElementById("btn-continue-session")?.addEventListener("click", () => { window.location.href = "./index.html"; });
      document.getElementById("btn-clear-session")?.addEventListener("click", () => {
        localStorage.removeItem(SESSION_KEY);
        box.classList.add("hidden");
        form?.classList.remove("hidden");
        setBanner("Enter the account details to switch account.");
      });
    }
  } catch {
    localStorage.removeItem(SESSION_KEY);
  }
  document.getElementById("btn-metamask-login")?.addEventListener("click", handleMetaMaskLogin);
  document.getElementById("btn-demo-login")?.addEventListener("click", handleDemoLogin);
  form?.addEventListener("submit", handleDemoLogin);
});
