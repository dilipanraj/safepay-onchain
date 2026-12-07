# safepay-onchain
# 🛡️ SafePay Onchain

**Risk-Adaptive, Walletless, Gasless Stablecoin Payments for First-Time Users**  
*Submitted by Team **Eleven** for **Code Relay 5.0** (IIT Bhubaneswar) — Web3 Track: Onchain Payments*

---

## 💡 Overview
First-time Web3 users face two major barriers: complex 12-word seed phrases and volatile gas tokens, paired with the fear that a single wrong address or social-engineering scam causes permanent, irreversible loss of funds.

**SafePay Onchain** brings UPI-like simplicity and smart safety guardrails to stablecoin payments on **Base Sepolia**:
- **Walletless Passkey Onboarding:** Sign in with device biometrics (ERC-4337 Smart Account) — zero seed phrases and zero native ETH required for gas (sponsored via Paymaster).
- **AI Contextual Risk Engine:** Evaluates transfer amount, recipient history, and contact mismatches in real time (`Low`, `Medium`, `High`, `Critical`).
- **Onchain Time-Lock Escrow (Undo Window):** High-risk or first-time P2P transfers lock inside `SafeEscrow.sol` for a configurable holding window, letting senders click **Cancel & Reclaim** before settlement if scammed.
- **Guardian Co-Pilot & Emergency Kill Switch:** Critical transfers require trusted guardian co-approval; one tap freezes outgoing transfers onchain.
- **Vernacular Voice Alerts:** Spoken audio warnings in English, Hindi, and Tamil via the Browser Web Speech API.

> **Prior Work Disclosure:** SafePay Onchain is a ground-up Web3 smart-account architecture inspired by our earlier Web2 UI/risk-scoring prototype (*SafeFinance*), with all Solidity smart contracts, ERC-4337 passkey flows, and onchain escrow logic engineered fresh for Code Relay 5.0.

---

## 🛠️ Tech Stack
- **Network:** Base Sepolia Testnet (`Chain ID: 84532`) — *Testnet/synthetic USDC only*
- **Smart Contracts:** Solidity `^0.8.20`, OpenZeppelin (`SafeEscrow.sol`, `MockUSDC.sol`)
- **Account Abstraction:** ERC-4337 Passkeys + Paymaster (ZeroDev / Pimlico), `viem`, `wagmi`
- **Frontend:** React, Vite, Tailwind CSS, Lucide Icons
- **AI & Voice:** Google Gemini API (`gemini-2.5-flash`) + Browser Web Speech API

---

## 🚀 Local Setup

1. **Clone the repository:**
   ```bash
   git clone [https://github.com/dilipanraj/safepay-onchain.git](https://github.com/dilipanraj/safepay-onchain.git)
   cd safepay-onchain
