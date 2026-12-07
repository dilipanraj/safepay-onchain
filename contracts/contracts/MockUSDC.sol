// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice Synthetic USDC-style token for testnet demonstrations only. It has no value.
contract MockUSDC is ERC20 {
    uint8 public constant TOKEN_DECIMALS = 6;
    uint256 public constant FAUCET_AMOUNT = 1_000 * 10 ** TOKEN_DECIMALS;
    uint256 public constant FAUCET_COOLDOWN = 1 days;
    uint256 public constant MAX_FAUCET_MINT = 10_000 * 10 ** TOKEN_DECIMALS;

    mapping(address account => uint256 timestamp) public lastFaucetAt;
    mapping(address account => uint256 amount) public faucetMinted;

    error FaucetCooldownActive(uint256 availableAt);
    error FaucetLimitReached(address account, uint256 lifetimeLimit);

    /// @notice Emitted for each faucet mint. ERC20 also emits its standard Transfer event.
    event Mint(address indexed account, uint256 amount);

    constructor() ERC20("Mock USDC", "USDC") {}

    function decimals() public pure override returns (uint8) {
        return TOKEN_DECIMALS;
    }

    /// @notice Mints 1,000 test USDC, at most once per day and 10 times per wallet.
    function faucet() external {
        uint256 previousClaim = lastFaucetAt[msg.sender];
        if (previousClaim != 0 && block.timestamp < previousClaim + FAUCET_COOLDOWN) {
            revert FaucetCooldownActive(previousClaim + FAUCET_COOLDOWN);
        }

        uint256 mintedAfterClaim = faucetMinted[msg.sender] + FAUCET_AMOUNT;
        if (mintedAfterClaim > MAX_FAUCET_MINT) {
            revert FaucetLimitReached(msg.sender, MAX_FAUCET_MINT);
        }

        lastFaucetAt[msg.sender] = block.timestamp;
        faucetMinted[msg.sender] = mintedAfterClaim;
        _mint(msg.sender, FAUCET_AMOUNT);
        emit Mint(msg.sender, FAUCET_AMOUNT);
    }
}
