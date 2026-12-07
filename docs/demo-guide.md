# Demo guide

1. Switch the wallet to Base Sepolia (chain ID `84532`).
2. Request synthetic USDC from `MockUSDC.faucet()`.
3. Analyze a recipient with `POST /api/risk/analyze`; explain that this score is advisory.
4. Approve the escrow contract to spend the chosen token amount.
5. For a critical transfer, configure the sender's trusted guardian onchain and create the escrow with `requiresGuardian=true`; otherwise create it with `false`.
6. Show the onchain `releaseAt` value from `escrows(escrowId)` as the timer source.
7. Demonstrate sender cancellation and verify funds return to sender.
8. Demonstrate guardian approval from the guardian wallet followed by release after the hold.
9. Freeze the connected sender and show that only their new escrow creation is blocked.
10. Show transaction hashes and metadata history. Clearly label all balances as testnet-only.
