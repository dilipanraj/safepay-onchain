# SafePay integration contract

This document is the browser-to-API and browser-to-contract contract for the SafePay demo. Local API base URL: `http://127.0.0.1:8000`; interactive OpenAPI docs: `http://127.0.0.1:8000/docs`.

Wallet addresses are normalized to lowercase by FastAPI. Amounts in REST bodies and browser helper calls are human USDC units with up to six decimal places (for example, `"12.50"`), never token base units. The contracts use six-decimal MockUSDC units.

## Frontend module setup

`frontend/js/api.js` exports `createApiClient()` and named REST functions: `health`, `analyzeRisk`, `createUser`, `getUser`, `updateUserSettings`, `addGuardian`, `getGuardians`, `requestGuardianApproval`, `recordTransaction`, `getTransactions`, and `getSecurityStatus`.

Set the API URL before importing the module for a hosted backend:

```js
globalThis.SAFEPAY_API_BASE_URL = "https://your-api.example";
const { default: api } = await import("./js/api.js");
```

`frontend/js/wallet.js` is an ES module using ethers v6. It imports `frontend/js/contracts.config.js` automatically. The checked-in config is an un-deployed placeholder with empty addresses. After deployment, `npm run deploy:base-sepolia` writes the exact contract addresses and compiled ABIs to both:

- `contracts/deployments/base-sepolia.json` for deployment records and tooling
- `frontend/js/contracts.config.js` for the browser wallet module

Rebuild or reload the frontend after deployment so it serves the generated module. Wallet exports include `checkBaseSepoliaNetwork`, `ensureBaseSepolia`, `connectWallet`, `getConnectedAddress`, `getMockUsdcBalance`, `requestMockUsdcFaucet`, `approveMockUsdc`, `approveSafeEscrow`, `setTrustedGuardian`, `getTrustedGuardian`, `createEscrow`, `getEscrow`, `cancelAndReclaim`, `releaseEscrow`, `approveEscrowByGuardian`, `isOutgoingFrozen`, `freezeOutgoing`, and `unfreezeOutgoing`.

Example:

```js
import api from "./js/api.js";
import { connectWallet, getMockUsdcBalance, requestMockUsdcFaucet } from "./js/wallet.js";

const wallet = await connectWallet(); // asks MetaMask to connect and switches to chain 84532
await requestMockUsdcFaucet(); // 1,000 synthetic USDC, subject to the wallet faucet limit
const balance = await getMockUsdcBalance(wallet.address);
const risk = await api.analyzeRisk({
  sender_wallet: wallet.address,
  recipient_wallet: "0x2222222222222222222222222222222222222222",
  amount: "25.00",
  recipient_first_time: true,
  previous_transaction_count: 0,
  recipient_name: "Sample recipient",
  address_verified: false,
});
```

The wallet helpers request user approval through MetaMask and wait for transaction receipts. They never accept or store private keys. Errors from fetch are exposed as `ApiError` with `status`, `detail`, and `body`; wallet validation errors use `WalletError`.

## REST endpoints

All request and response bodies are JSON. Wallet fields are EVM addresses (`0x` plus 40 hexadecimal characters). FastAPI validation failures return `422`.

### `GET /api/health`

Response:

```json
{"status":"ok"}
```

### `POST /api/risk/analyze`

Request:

```json
{
  "sender_wallet": "0x1111111111111111111111111111111111111111",
  "recipient_wallet": "0x2222222222222222222222222222222222222222",
  "amount": "25.00",
  "recipient_first_time": true,
  "previous_transaction_count": 0,
  "recipient_name": "Sample recipient",
  "address_verified": false
}
```

`recipient_name` is optional, max length 80. `recipient_first_time` defaults to `true`, `previous_transaction_count` to `0`, and `address_verified` to `false`. `amount` must be positive, at most 1,000,000 USDC, and have no more than six fractional digits.

Response fields:

```json
{
  "risk_score": 55,
  "risk_level": "HIGH",
  "reasons": ["This wallet has not been recorded as a previous recipient."],
  "warnings": ["The recipient address has not been independently verified."],
  "requires_escrow": true,
  "requires_guardian": false,
  "recommended_action": "ESCROW"
}
```

`risk_level` is `LOW|MEDIUM|HIGH|CRITICAL`; `recommended_action` is `PROCEED|REVIEW|ESCROW|GUARDIAN_APPROVAL|BLOCK`. Gemini output is validated with Pydantic. If Gemini is unset, unavailable, or returns invalid data, deterministic Python rules supply the response. These scores are advisory and do not authorize contract actions.

### `POST /api/users`

Request:

```json
{"wallet_address":"0x1111111111111111111111111111111111111111","display_name":"Dilipan","preferred_language":"en"}
```

`display_name` is optional and max 80 characters. `preferred_language` is `en|hi|ta` and defaults to `en`. Creates or updates one profile; returns `id`, normalized `wallet_address`, `display_name`, `preferred_language`, and ISO `created_at`.

### `GET /api/users/{wallet_address}`

Returns the same profile fields. Returns `404` when no profile exists and `422` for a malformed wallet address.

### `PUT /api/users/{wallet_address}/settings`

Request (either or both fields may be provided):

```json
{"preferred_language":"ta","voice_alerts_enabled":false}
```

Response:

```json
{"wallet_address":"0x1111111111111111111111111111111111111111","preferred_language":"ta","voice_alerts_enabled":false,"updated_at":"2026-12-07T12:00:00Z"}
```

### `POST /api/guardians`

Request:

```json
{"sender_wallet":"0x1111111111111111111111111111111111111111","guardian_wallet":"0x3333333333333333333333333333333333333333"}
```

Response fields: `id`, `sender_wallet`, `guardian_wallet`, `is_active`, `created_at`. Reposting the same pair reactivates it without creating a duplicate. A wallet cannot be its own guardian (`422`). This creates backend contact metadata only. The sender must separately call `SafeEscrow.setTrustedGuardian(address)` on Base Sepolia.

### `GET /api/guardians/{wallet_address}`

Returns an array of active guardian metadata records with the same fields as the create response.

### `POST /api/guardians/approve`

Request:

```json
{
  "sender_wallet":"0x1111111111111111111111111111111111111111",
  "guardian_wallet":"0x3333333333333333333333333333333333333333",
  "escrow_id":4,
  "transaction_hash":"0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}
```

`transaction_hash` is optional. Response:

```json
{"accepted":true,"escrow_id":4,"transaction_hash":"0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","onchain_action_required":true,"message":"Guardian registration validated; this API cannot approve an escrow onchain."}
```

Returns `403` if the pair is not an active backend contact. This endpoint does not approve or record an onchain approval. The configured guardian must connect their own wallet and call `SafeEscrow.approveByGuardian(uint256)`.

### `POST /api/transactions`

Request:

```json
{
  "sender_wallet":"0x1111111111111111111111111111111111111111",
  "recipient_wallet":"0x2222222222222222222222222222222222222222",
  "amount":"25.00",
  "risk_score":55,
  "risk_level":"HIGH",
  "transaction_hash":"0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "escrow_id":4,
  "status":"PENDING"
}
```

`transaction_hash` and `escrow_id` are optional. `risk_score` is 0–100, `risk_level` is `LOW|MEDIUM|HIGH|CRITICAL`, and status is `SUBMITTED|PENDING|RELEASED|CANCELLED|FAILED` (default `SUBMITTED`). The response adds `id` and ISO `created_at`. Hashes are normalized to lowercase; an already stored hash returns `409`.

### `GET /api/transactions/{wallet_address}`

Returns an array of the sender's most recent transaction metadata records, up to 100, using the create-response fields.

### `GET /api/escrows?wallet_address={wallet_address}`

Returns up to 100 transaction metadata records for that sender where `escrow_id` is present. The response uses the `TransactionOut` fields from `POST /api/transactions`. This endpoint reads the SafePay database only; use `wallet.js` `getEscrow(escrowId)` for the authoritative contract status and release timestamp.

### `GET /api/security/status/{wallet_address}`

Response:

```json
{
  "wallet_address":"0x1111111111111111111111111111111111111111",
  "profile_exists":true,
  "source_of_truth":"blockchain",
  "message":"Escrow and freeze status must be read from the deployed contract."
}
```

This API does not report live chain state. Query the contract for escrow and freeze status.

## Solidity client ABI signatures

Use the complete compiler-generated ABIs from the deployment files. The signatures below identify the browser calls and are available on the generated ABIs.

### `MockUSDC`

```solidity
function name() view returns (string)
function symbol() view returns (string)
function decimals() view returns (uint8)                 // returns 6
function balanceOf(address account) view returns (uint256)
function allowance(address owner, address spender) view returns (uint256)
function approve(address spender, uint256 value) returns (bool)
function faucet()
event Mint(address indexed account, uint256 amount)
event Transfer(address indexed from, address indexed to, uint256 value) // OpenZeppelin ERC-20
```

Faucet amount is `1000 * 10^6` base units, with one claim per wallet per 24 hours and a lifetime cap of `10000 * 10^6` base units.

### `SafeEscrow`

```solidity
function setHoldDuration(uint64 newDuration)                         // owner; 30 seconds to 30 days
function holdDuration() view returns (uint64)
function trustedGuardianOf(address sender) view returns (address)
function setTrustedGuardian(address newGuardian)                      // sender configures their own guardian
function createEscrow(address recipient, uint256 amount, bool requiresGuardian) returns (uint256 escrowId)
function escrows(uint256 escrowId) view returns (
  address sender, address recipient, address guardian, uint256 amount,
  uint64 releaseAt, Status status, bool requiresGuardian, bool guardianApproved
)
function nextEscrowId() view returns (uint256)
function approveByGuardian(uint256 escrowId)                          // assigned guardian only
function cancelAndReclaim(uint256 escrowId)                           // sender only, while pending
function release(uint256 escrowId)                                     // recipient only, after releaseAt
function outgoingFrozen(address sender) view returns (bool)
function freezeOutgoing()                                              // freezes caller's new escrows
function unfreezeOutgoing()                                            // caller only
```

`Status` enum values are `0=Pending`, `1=Released`, and `2=Cancelled`. Creation returns the escrow ID in `EscrowCreated`; the wallet helper parses this event from the mined receipt. `releaseAt` is a Unix timestamp in seconds and is the timer source. A sender may reclaim while status is still pending, including after expiry if the recipient has not released. A critical escrow must be created with `requiresGuardian=true` after the sender sets a trusted guardian; that exact guardian is snapshotted. The recipient releases after the hold expires and guardian approval is present when required.

Events: `HoldDurationUpdated(uint64 previousDuration,uint64 newDuration)`, `TrustedGuardianUpdated(address indexed sender,address indexed previousGuardian,address indexed newGuardian)`, `EscrowCreated(uint256 indexed escrowId,address indexed sender,address indexed recipient,uint256 amount,uint64 releaseAt,address guardian,bool requiresGuardian)`, `GuardianApproved(uint256 indexed escrowId,address indexed guardian)`, `EscrowCancelled(uint256 indexed escrowId,address indexed sender,uint256 amount)`, `EscrowReleased(uint256 indexed escrowId,address indexed recipient,uint256 amount)`, `OutgoingFrozen(address indexed sender)`, and `OutgoingUnfrozen(address indexed sender)`.

## End-to-end integration order

1. Start the FastAPI backend and configure CORS for the origin serving Fahima's pages.
2. Deploy using `cd contracts && npm run deploy:base-sepolia`. The script checks chain ID `84532`, deploys MockUSDC first and SafeEscrow with that token address, then writes the JSON deployment record and browser module. Rebuild or reload the frontend to load the generated config.
3. Call `connectWallet()` and `requestMockUsdcFaucet()`. Use `getMockUsdcBalance(address)` for the displayed balance.
4. Call `api.analyzeRisk(payload)` using the risk request above. Keep the returned risk decision in the UI; the API does not transact.
5. Before a critical escrow, call `setTrustedGuardian(guardianAddress)` from the sender wallet. `api.addGuardian({sender_wallet,guardian_wallet})` is optional contact metadata and does not configure the contract.
6. Call `approveSafeEscrow(amount)` and then `createEscrow(recipientAddress, amount, {requiresGuardian})`. Save the returned `escrowId`, `releaseAt`, and receipt `transactionHash`.
7. Record metadata with `api.recordTransaction(...)`. Set `transaction_hash` to the mined hash and `status` to `PENDING`; the database row is not proof of chain state.
8. Read `getEscrow(escrowId)` for status, guardian approval, and `releaseAt`. The sender calls `cancelAndReclaim(escrowId)` to reclaim a pending escrow. After expiry and any required approval, the recipient calls `releaseEscrow(escrowId)`.
9. For guardian approval, the guardian wallet calls `approveEscrowByGuardian(escrowId)`. The optional API approval request only checks backend contact metadata.
10. Call `freezeOutgoing()` or `unfreezeOutgoing()` from the connected sender wallet; read `isOutgoingFrozen(address)` from SafeEscrow for status. The freeze affects that sender's new escrow creation only.

## Errors and rate limits

FastAPI validation failures return `422`; missing user profiles return `404`; duplicate transaction hashes return `409`; guardian approval requests for an unregistered pair return `403`. Sensitive routes are rate-limited. Contract failures use custom Solidity errors from the loaded ABI and should be shown as wallet/transaction errors in the UI.
