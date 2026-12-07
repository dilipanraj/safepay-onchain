# SafePay integration architecture

SafePay has three separate integration paths. The browser calls FastAPI for risk recommendations and app metadata, the browser wallet submits user-authorized transactions to Base Sepolia, and the deployment script publishes addresses and ABIs for the browser module to load.

```text
                              ┌─ Gemini (if configured)
Browser ── REST /api/* ──> FastAPI ──> deterministic risk fallback
   │                           └────> PostgreSQL metadata
   │
   ├── ethers v6 + MetaMask ────────> Base Sepolia
   │                                  ├─ MockUSDC
   │                                  └─ SafeEscrow
   │
   └── imports contracts.config.js <── deploy.js
                                       ├─ contracts/deployments/base-sepolia.json
                                       └─ frontend/js/contracts.config.js
```

## Deployment-to-browser configuration

Run `cd contracts && npm run deploy:base-sepolia` with the Base Sepolia RPC URL and a dedicated testnet deployer configured. The script checks the chain ID before submitting transactions, deploys `MockUSDC`, then deploys `SafeEscrow` with the MockUSDC address.

Once both deployments are mined, it obtains complete ABIs from the Hardhat artifacts and writes the same deployment object to:

- `contracts/deployments/base-sepolia.json`, the durable deployment record
- `frontend/js/contracts.config.js`, an ES module imported by `frontend/js/wallet.js`

The frontend config includes network name, chain ID, deployer address, each contract address, deployment transaction hash, and ABI. The repository version is an empty-address placeholder until a deployment happens. Rebuild or reload the frontend after deployment so the generated module is served.

## Request and transaction flow

1. `frontend/js/api.js` sends JSON requests to FastAPI. `POST /api/risk/analyze` returns a Pydantic-validated advisory response from Gemini or deterministic fallback rules.
2. The UI presents the result and chooses whether to request escrow or guardian approval. Risk metadata never authorizes a transaction.
3. `frontend/js/wallet.js` checks or switches the injected wallet to Base Sepolia (chain ID `84532`), loads addresses and ABIs from `contracts.config.js`, and prompts MetaMask for each state change.
4. The sender obtains test USDC from `MockUSDC.faucet()`, approves SafeEscrow, and calls `SafeEscrow.createEscrow(address,uint256,bool)`. For critical transfers, the sender first sets a trusted guardian and creates the escrow with `requiresGuardian=true`.
5. The contract emits `EscrowCreated` with the escrow ID and `releaseAt`. The wallet helper returns those values with the mined transaction hash. The frontend uses `releaseAt` from chain state for its countdown.
6. The sender may call `cancelAndReclaim(uint256)` while escrow status is Pending. Once the hold expires, a required guardian calls `approveByGuardian(uint256)` and the recipient calls `release(uint256)`.
7. The frontend may send transaction hashes, risk output, and lifecycle labels to the REST API for history. Those rows are user-supplied metadata; contract state remains authoritative.

## Backend/API boundary

FastAPI validates request shapes, applies route rate limits, stores user settings, trusted-contact metadata, risk analysis, and transaction metadata, and responds with JSON. `GET /api/escrows?wallet_address=...` filters escrow-linked transaction metadata; it does not query contract state. The Gemini key and database URL stay in backend environment variables. The optional `/api/guardians/approve` endpoint checks that a pair exists in backend metadata and returns `onchain_action_required: true`; only the guardian wallet transaction can approve a contract escrow.

The API does not read Base Sepolia state. A transaction record can be missing, delayed, stale, or incorrect. The UI must use `wallet.js` contract reads (`getEscrow`, `getTrustedGuardian`, `isOutgoingFrozen`, and token balance) to display live state.

## Contract permissions and sources of truth

- MockUSDC is synthetic testnet-only currency with a six-decimal balance, 24-hour wallet faucet cooldown, and 10,000-token lifetime wallet cap.
- The SafeEscrow owner may set the hold duration within 30 seconds to 30 days. Each escrow snapshots its release timestamp at creation.
- A sender controls their own trusted guardian and outgoing freeze. No account can change another sender's guardian or freeze.
- Only the assigned guardian approves a critical escrow. Only the recipient releases after expiry. Only the sender reclaims while pending.
- The outgoing freeze blocks that sender's new escrow creation. It does not block recovery of existing escrow funds.
- The contract has no administrator withdrawal method.

For exact JSON payloads, route responses, function signatures, and browser helper examples, see [api.md](api.md).
