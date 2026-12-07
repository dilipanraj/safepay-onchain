// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

interface IEscrowCreateCallback {
    function createEscrow(address recipient, uint256 amount, bool requiresGuardian) external returns (uint256);
}

/// @dev Test-only adversarial token that attempts one nested escrow call during transferFrom.
contract ReentrantERC20Mock is ERC20 {
    IEscrowCreateCallback public target;
    address public callbackRecipient;
    bool public callbackEnabled;
    bool public callbackSucceeded;

    constructor() ERC20("Reentrant Test Token", "RTT") {}

    function mint(address account, uint256 amount) external {
        _mint(account, amount);
    }

    function arm(address escrow, address recipient) external {
        target = IEscrowCreateCallback(escrow);
        callbackRecipient = recipient;
        callbackEnabled = true;
        callbackSucceeded = false;
    }

    function transferFrom(address from, address to, uint256 value) public override returns (bool) {
        bool transferred = super.transferFrom(from, to, value);
        if (callbackEnabled) {
            callbackEnabled = false;
            try target.createEscrow(callbackRecipient, 1, false) {
                callbackSucceeded = true;
            } catch {}
            callbackEnabled = true;
        }
        return transferred;
    }
}
