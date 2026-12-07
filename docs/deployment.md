# Base Sepolia deployment

1. Install Node.js 20+, then `cd contracts && npm install`.
2. Copy root `.env.example` to `.env` and set `BASE_SEPOLIA_RPC_URL` and a dedicated testnet-only `DEPLOYER_PRIVATE_KEY`.
3. Fund that wallet with Base Sepolia test ETH from an official faucet.
4. Run `cd contracts && npm test` and `npm run deploy:base-sepolia`.
5. The script prints the addresses and writes the addresses, ABIs, and deployment transaction hashes to `contracts/deployments/base-sepolia.json`. Confirm the deployment transactions using a Base Sepolia explorer, then fill in the record below.

Never commit `.env`. Do not use real funds. Deployment has not yet been performed by this repository setup.

## Verified deployment record

| Network | Chain ID | MockUSDC | SafeEscrow | Deployment txs |
|---|---:|---|---|---|
| Base Sepolia | 84532 | Not deployed | Not deployed | Not deployed |
