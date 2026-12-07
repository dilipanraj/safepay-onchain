// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @notice Test-token escrow with a sender-controlled recovery path and optional guardian approval.
/// @dev This contract deliberately has no administrator fund withdrawal or recovery function.
contract SafeEscrow is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint64 public constant DEFAULT_HOLD_DURATION = 90 seconds;
    uint64 public constant MIN_HOLD_DURATION = 30 seconds;
    uint64 public constant MAX_HOLD_DURATION = 30 days;

    enum Status {
        Pending,
        Released,
        Cancelled
    }

    struct Escrow {
        address sender;
        address recipient;
        address guardian;
        uint256 amount;
        uint64 releaseAt;
        Status status;
        bool requiresGuardian;
        bool guardianApproved;
    }

    IERC20 public immutable token;
    uint64 public holdDuration = DEFAULT_HOLD_DURATION;
    uint256 public nextEscrowId;

    mapping(uint256 escrowId => Escrow escrow) public escrows;
    mapping(address sender => address guardian) public trustedGuardianOf;
    mapping(address sender => bool frozen) public outgoingFrozen;

    error InvalidToken(address tokenAddress);
    error InvalidDuration(uint64 duration);
    error InvalidRecipient(address recipient);
    error InvalidGuardian(address guardian);
    error GuardianNotConfigured(address sender);
    error ZeroAmount();
    error OutgoingIsFrozen(address sender);
    error AlreadyFrozen(address sender);
    error NotFrozen(address sender);
    error EscrowNotFound(uint256 escrowId);
    error EscrowNotPending(uint256 escrowId);
    error NotEscrowSender(address caller, uint256 escrowId);
    error NotEscrowRecipient(address caller, uint256 escrowId);
    error HoldPeriodActive(uint256 releaseAt);
    error GuardianApprovalRequired(uint256 escrowId);
    error NotAssignedGuardian(address caller, uint256 escrowId);
    error GuardianAlreadyApproved(uint256 escrowId);
    error ReleaseTimestampOverflow();

    event HoldDurationUpdated(uint64 previousDuration, uint64 newDuration);
    event TrustedGuardianUpdated(address indexed sender, address indexed previousGuardian, address indexed newGuardian);
    event EscrowCreated(
        uint256 indexed escrowId,
        address indexed sender,
        address indexed recipient,
        uint256 amount,
        uint64 releaseAt,
        address guardian,
        bool requiresGuardian
    );
    event EscrowCancelled(uint256 indexed escrowId, address indexed sender, uint256 amount);
    event EscrowReleased(uint256 indexed escrowId, address indexed recipient, uint256 amount);
    event GuardianApproved(uint256 indexed escrowId, address indexed guardian);
    event OutgoingFrozen(address indexed sender);
    event OutgoingUnfrozen(address indexed sender);

    constructor(IERC20 tokenAddress) Ownable(msg.sender) {
        if (address(tokenAddress) == address(0) || address(tokenAddress).code.length == 0) {
            revert InvalidToken(address(tokenAddress));
        }
        token = tokenAddress;
    }

    /// @notice Owner can configure only the future escrow hold duration.
    /// @dev Existing escrows keep the release timestamp recorded at creation.
    function setHoldDuration(uint64 newDuration) external onlyOwner {
        if (newDuration < MIN_HOLD_DURATION || newDuration > MAX_HOLD_DURATION) {
            revert InvalidDuration(newDuration);
        }

        uint64 previousDuration = holdDuration;
        holdDuration = newDuration;
        emit HoldDurationUpdated(previousDuration, newDuration);
    }

    /// @notice Sender sets or clears their own trusted guardian; cannot affect other senders.
    function setTrustedGuardian(address newGuardian) external {
        if (newGuardian == msg.sender) revert InvalidGuardian(newGuardian);

        address previousGuardian = trustedGuardianOf[msg.sender];
        trustedGuardianOf[msg.sender] = newGuardian;
        emit TrustedGuardianUpdated(msg.sender, previousGuardian, newGuardian);
    }

    /// @notice Freeze only the caller's future escrow creations.
    /// @dev Existing pending escrows can still be cancelled or completed.
    function freezeOutgoing() external {
        if (outgoingFrozen[msg.sender]) revert AlreadyFrozen(msg.sender);
        outgoingFrozen[msg.sender] = true;
        emit OutgoingFrozen(msg.sender);
    }

    function unfreezeOutgoing() external {
        if (!outgoingFrozen[msg.sender]) revert NotFrozen(msg.sender);
        outgoingFrozen[msg.sender] = false;
        emit OutgoingUnfrozen(msg.sender);
    }

    /// @param requiresGuardian Set true for critical payments; the sender's configured guardian is snapshotted.
    function createEscrow(address recipient, uint256 amount, bool requiresGuardian)
        external
        nonReentrant
        returns (uint256 escrowId)
    {
        if (outgoingFrozen[msg.sender]) revert OutgoingIsFrozen(msg.sender);
        if (recipient == address(0) || recipient == msg.sender) revert InvalidRecipient(recipient);
        if (amount == 0) revert ZeroAmount();

        address guardian = requiresGuardian ? trustedGuardianOf[msg.sender] : address(0);
        if (requiresGuardian && guardian == address(0)) revert GuardianNotConfigured(msg.sender);

        uint256 releaseTimestamp = block.timestamp + uint256(holdDuration);
        if (releaseTimestamp > type(uint64).max) revert ReleaseTimestampOverflow();
        uint64 releaseAt = uint64(releaseTimestamp);
        escrowId = nextEscrowId++;

        escrows[escrowId] = Escrow({
            sender: msg.sender,
            recipient: recipient,
            guardian: guardian,
            amount: amount,
            releaseAt: releaseAt,
            status: Status.Pending,
            requiresGuardian: requiresGuardian,
            guardianApproved: !requiresGuardian
        });

        token.safeTransferFrom(msg.sender, address(this), amount);
        emit EscrowCreated(escrowId, msg.sender, recipient, amount, releaseAt, guardian, requiresGuardian);
    }

    /// @notice Only the guardian snapshotted when this critical escrow was created can approve it.
    function approveByGuardian(uint256 escrowId) external {
        Escrow storage escrow = _pendingEscrow(escrowId);
        if (!escrow.requiresGuardian || msg.sender != escrow.guardian) {
            revert NotAssignedGuardian(msg.sender, escrowId);
        }
        if (escrow.guardianApproved) revert GuardianAlreadyApproved(escrowId);

        escrow.guardianApproved = true;
        emit GuardianApproved(escrowId, msg.sender);
    }

    /// @notice Sender can reclaim while the escrow is pending, including after expiry if recipient has not released.
    /// @dev This prevents an unresponsive recipient or guardian from trapping sender funds after the timer.
    function cancelAndReclaim(uint256 escrowId) external nonReentrant {
        Escrow storage escrow = _pendingEscrow(escrowId);
        if (msg.sender != escrow.sender) revert NotEscrowSender(msg.sender, escrowId);

        escrow.status = Status.Cancelled;
        token.safeTransfer(escrow.sender, escrow.amount);
        emit EscrowCancelled(escrowId, escrow.sender, escrow.amount);
    }

    /// @notice Recipient releases the payment after the hold expires and any required guardian approves.
    function release(uint256 escrowId) external nonReentrant {
        Escrow storage escrow = _pendingEscrow(escrowId);
        if (msg.sender != escrow.recipient) revert NotEscrowRecipient(msg.sender, escrowId);
        if (block.timestamp < escrow.releaseAt) revert HoldPeriodActive(escrow.releaseAt);
        if (!escrow.guardianApproved) revert GuardianApprovalRequired(escrowId);

        escrow.status = Status.Released;
        token.safeTransfer(escrow.recipient, escrow.amount);
        emit EscrowReleased(escrowId, escrow.recipient, escrow.amount);
    }

    function _pendingEscrow(uint256 escrowId) private view returns (Escrow storage escrow) {
        if (escrowId >= nextEscrowId) revert EscrowNotFound(escrowId);
        escrow = escrows[escrowId];
        if (escrow.status != Status.Pending) revert EscrowNotPending(escrowId);
    }
}
