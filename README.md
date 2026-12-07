# 🛡️ SafePay Onchain

**UPI-Inspired Stablecoin Payment Safety Layer on Base Sepolia Testnet**  
*Built by Team **Eleven** (Dilipan Raj & Fahima) for **Code Relay 5.0 — IIT Bhubaneswar** (Web3: Onchain Payments Track)*

> ⚠️ **Testnet Disclaimer:** SafePay Onchain operates strictly on **Base Sepolia Testnet (Chain ID 84532)** using synthetic `MockUSDC` tokens with **no real monetary value**. Never use real funds, mainnet wallets, or enter seed phrases/private keys.

---

## 🚨 The Problem
Crypto payments are intimidating and unforgiving for everyday users. A single wrong digit in a recipient address or falling for a scam link results in permanent, irreversible loss of funds—with no "undo" button, no fraud warning, and no trusted family co-signer.

## 💡 The Solution
**SafePay Onchain** brings the simplicity and safety guardrails of Indian UPI apps to Web3 stablecoin payments:
1. **AI Pre-Transaction Risk Analysis:** Google Gemini (with deterministic Python fallback rules) evaluates first-time recipients, unusual amounts, and address/name mismatches before any transaction is signed.
2. **Smart-Contract Escrow & Safety Window:** Low-risk transfers settle immediately, while elevated-risk transfers automatically route into `SafeEscrow.sol` with a configurable countdown timer (90-second default for demo).
3. **One-Click Cancel & Reclaim:** Senders can cancel pending escrow transfers and reclaim 100% of their funds directly onchain before the safety window expires.
4. **Trusted Guardian Multi-Sig:** High-risk or critical transfers require onchain approval from a user-designated Trusted Guardian.
5. **Emergency Kill Switch:** Contract-enforced outgoing transfer freeze to stop unauthorized drains immediately.
6. **Multilingual Voice Warnings:** Browser voice alerts (`Web Speech API`) in **English, Hindi, and Tamil** warn users before high-risk transfers.

---

## 🏗️ Tech Stack
* **Frontend:** HTML5, CSS3, Vanilla JavaScript (ES6+), `ethers.js` v6, Lucide Icons, Web Speech API
* **Backend:** Python 3.11+, FastAPI, Uvicorn, Pydantic, SQLAlchemy, Alembic
* **Database:** PostgreSQL (Supabase compatible)
* **Smart Contracts:** Solidity `^0.8.20`, OpenZeppelin Contracts, Hardhat
* **Blockchain Network:** Base Sepolia Testnet (`Chain ID: 84532`)
* **AI Engine:** Google Gemini API (Structured JSON Output + Deterministic Python Fallback)

---

## 📁 Project Structure
```text
safepay-onchain/
├── frontend/          # HTML, CSS, Vanilla JS, ethers.js, Web Speech API
├── backend/           # Python FastAPI REST API, Gemini risk engine, SQLAlchemy models
├── contracts/         # Solidity smart contracts (MockUSDC, SafeEscrow), Hardhat tests & deploy scripts
├── docs/              # Architecture, API reference, deployment & demo guide
├── .gitignore
└── README.md
```

## Base Sepolia deployment

Hardhat targets Base Sepolia (chain ID `84532`). Copy `contracts/.env.example` to `contracts/.env`, configure a dedicated testnet deployer key and RPC URL locally, then run `cd contracts && npm run deploy:base-sepolia`. Hardhat also accepts the root `.env` as a fallback. Never commit populated env files or use a wallet holding real funds.

No Base Sepolia deployment has been recorded in this workspace because no deployer key is configured. Contract addresses and deployment hashes are therefore unavailable. When deployment succeeds, the script writes both contracts' addresses, transaction hashes, and ABIs to `contracts/deployments/base-sepolia.json` and generates `frontend/js/contracts.config.js`. See [docs/deployment.md](docs/deployment.md) for the deployment record and explorer verification steps.
