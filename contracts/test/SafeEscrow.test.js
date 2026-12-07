const { expect } = require("chai");
const { ethers } = require("hardhat");

const paymentAmount = ethers.parseUnits("10", 6);

async function deployFixture() {
  const [owner, sender, recipient, guardian, stranger, otherSender] = await ethers.getSigners();
  const Token = await ethers.getContractFactory("MockUSDC");
  const token = await Token.deploy();
  const Escrow = await ethers.getContractFactory("SafeEscrow");
  const escrow = await Escrow.deploy(await token.getAddress());

  for (const account of [sender, otherSender]) {
    await token.connect(account).faucet();
    await token.connect(account).approve(await escrow.getAddress(), ethers.MaxUint256);
  }

  return { owner, sender, recipient, guardian, stranger, otherSender, token, escrow };
}

async function movePast(timestamp) {
  const currentBlock = await ethers.provider.getBlock("latest");
  const seconds = Number(timestamp - BigInt(currentBlock.timestamp));
  if (seconds > 0) await ethers.provider.send("evm_increaseTime", [seconds]);
  await ethers.provider.send("evm_mine", []);
}

async function createStandardEscrow(escrow, sender, recipient, amount = paymentAmount) {
  const tx = await escrow.connect(sender).createEscrow(recipient.address, amount, false);
  const receipt = await tx.wait();
  const event = receipt.logs.map((log) => {
    try { return escrow.interface.parseLog(log); } catch { return null; }
  }).find((parsed) => parsed?.name === "EscrowCreated");
  return { receipt, escrowId: event.args.escrowId, releaseAt: event.args.releaseAt };
}

describe("SafeEscrow", function () {
  describe("configuration and input validation", function () {
    it("starts with the 90-second hold and documents the supported bounds", async function () {
      const { escrow } = await deployFixture();
      expect(await escrow.holdDuration()).to.equal(90);
      expect(await escrow.DEFAULT_HOLD_DURATION()).to.equal(90);
      expect(await escrow.MIN_HOLD_DURATION()).to.equal(30);
      expect(await escrow.MAX_HOLD_DURATION()).to.equal(30 * 24 * 60 * 60);
    });

    it("rejects a zero address or non-contract token", async function () {
      const Escrow = await ethers.getContractFactory("SafeEscrow");
      await expect(Escrow.deploy(ethers.ZeroAddress))
        .to.be.revertedWithCustomError(Escrow, "InvalidToken").withArgs(ethers.ZeroAddress);
      const [owner, eoa] = await ethers.getSigners();
      await expect(Escrow.deploy(eoa.address))
        .to.be.revertedWithCustomError(Escrow, "InvalidToken").withArgs(eoa.address);
    });

    it("allows only the owner to set a duration within inclusive bounds", async function () {
      const { owner, stranger, escrow } = await deployFixture();
      await expect(escrow.connect(stranger).setHoldDuration(120))
        .to.be.revertedWithCustomError(escrow, "OwnableUnauthorizedAccount").withArgs(stranger.address);
      await expect(escrow.connect(owner).setHoldDuration(29))
        .to.be.revertedWithCustomError(escrow, "InvalidDuration").withArgs(29);
      await expect(escrow.connect(owner).setHoldDuration(30 * 24 * 60 * 60 + 1))
        .to.be.revertedWithCustomError(escrow, "InvalidDuration");

      await expect(escrow.connect(owner).setHoldDuration(30))
        .to.emit(escrow, "HoldDurationUpdated").withArgs(90, 30);
      await expect(escrow.connect(owner).setHoldDuration(30 * 24 * 60 * 60))
        .to.emit(escrow, "HoldDurationUpdated");
    });

    it("rejects zero, self, and zero-value escrow requests", async function () {
      const { sender, recipient, escrow } = await deployFixture();
      await expect(escrow.connect(sender).createEscrow(ethers.ZeroAddress, 1, false))
        .to.be.revertedWithCustomError(escrow, "InvalidRecipient").withArgs(ethers.ZeroAddress);
      await expect(escrow.connect(sender).createEscrow(sender.address, 1, false))
        .to.be.revertedWithCustomError(escrow, "InvalidRecipient").withArgs(sender.address);
      await expect(escrow.connect(sender).createEscrow(recipient.address, 0, false))
        .to.be.revertedWithCustomError(escrow, "ZeroAmount");
    });

    it("reverts atomically when token approval or balance is insufficient", async function () {
      const { sender, recipient, token, escrow } = await deployFixture();
      await token.connect(sender).approve(await escrow.getAddress(), 0);
      await expect(escrow.connect(sender).createEscrow(recipient.address, paymentAmount, false)).to.be.reverted;
      expect(await escrow.nextEscrowId()).to.equal(0);
      expect((await escrow.escrows(0)).sender).to.equal(ethers.ZeroAddress);
    });

    it("blocks a malicious token's nested escrow creation during transferFrom", async function () {
      const [owner, sender, recipient] = await ethers.getSigners();
      const Token = await ethers.getContractFactory("ReentrantERC20Mock");
      const token = await Token.deploy();
      const Escrow = await ethers.getContractFactory("SafeEscrow");
      const escrow = await Escrow.deploy(await token.getAddress());
      await token.mint(sender.address, paymentAmount);
      await token.connect(sender).approve(await escrow.getAddress(), ethers.MaxUint256);
      await token.arm(await escrow.getAddress(), recipient.address);

      await escrow.connect(sender).createEscrow(recipient.address, paymentAmount, false);
      expect(await token.callbackSucceeded()).to.equal(false);
      expect(await escrow.nextEscrowId()).to.equal(1);
      expect((await escrow.escrows(0)).amount).to.equal(paymentAmount);
    });
  });

  describe("escrow lifecycle", function () {
    it("locks tokens, snapshots the release time, and releases to the recipient after expiry", async function () {
      const { sender, recipient, stranger, token, escrow } = await deployFixture();
      const { escrowId, releaseAt } = await createStandardEscrow(escrow, sender, recipient);
      const record = await escrow.escrows(escrowId);
      expect(record.sender).to.equal(sender.address);
      expect(record.recipient).to.equal(recipient.address);
      expect(record.amount).to.equal(paymentAmount);
      expect(record.status).to.equal(0);
      expect(record.requiresGuardian).to.equal(false);
      expect(record.guardianApproved).to.equal(true);
      expect(await token.balanceOf(await escrow.getAddress())).to.equal(paymentAmount);
      expect(await token.balanceOf(recipient.address)).to.equal(0);

      await expect(escrow.connect(stranger).release(escrowId))
        .to.be.revertedWithCustomError(escrow, "NotEscrowRecipient").withArgs(stranger.address, escrowId);
      await expect(escrow.connect(recipient).release(escrowId))
        .to.be.revertedWithCustomError(escrow, "HoldPeriodActive");

      await movePast(releaseAt);
      await expect(escrow.connect(recipient).release(escrowId))
        .to.emit(escrow, "EscrowReleased").withArgs(escrowId, recipient.address, paymentAmount);
      expect((await escrow.escrows(escrowId)).status).to.equal(1);
      expect(await token.balanceOf(recipient.address)).to.equal(paymentAmount);
      expect(await token.balanceOf(await escrow.getAddress())).to.equal(0);
    });

    it("uses the hold duration at creation even if the owner later changes the setting", async function () {
      const { owner, sender, recipient, escrow } = await deployFixture();
      const { escrowId, releaseAt } = await createStandardEscrow(escrow, sender, recipient);
      await escrow.connect(owner).setHoldDuration(30);
      expect((await escrow.escrows(escrowId)).releaseAt).to.equal(releaseAt);
      await expect(escrow.connect(recipient).release(escrowId))
        .to.be.revertedWithCustomError(escrow, "HoldPeriodActive");
    });

    it("lets only the sender reclaim a pending escrow and prevents double cancellation", async function () {
      const { sender, recipient, stranger, token, escrow } = await deployFixture();
      const { escrowId } = await createStandardEscrow(escrow, sender, recipient);
      await expect(escrow.connect(stranger).cancelAndReclaim(escrowId))
        .to.be.revertedWithCustomError(escrow, "NotEscrowSender").withArgs(stranger.address, escrowId);
      await expect(escrow.connect(sender).cancelAndReclaim(escrowId))
        .to.emit(escrow, "EscrowCancelled").withArgs(escrowId, sender.address, paymentAmount);
      expect((await escrow.escrows(escrowId)).status).to.equal(2);
      expect(await token.balanceOf(sender.address)).to.equal(ethers.parseUnits("1000", 6));
      expect(await token.balanceOf(await escrow.getAddress())).to.equal(0);
      await expect(escrow.connect(sender).cancelAndReclaim(escrowId))
        .to.be.revertedWithCustomError(escrow, "EscrowNotPending").withArgs(escrowId);
    });

    it("allows sender reclaim after expiry if the recipient has not released", async function () {
      const { sender, recipient, token, escrow } = await deployFixture();
      const { escrowId, releaseAt } = await createStandardEscrow(escrow, sender, recipient);
      await movePast(releaseAt);
      await escrow.connect(sender).cancelAndReclaim(escrowId);
      expect((await escrow.escrows(escrowId)).status).to.equal(2);
      expect(await token.balanceOf(sender.address)).to.equal(ethers.parseUnits("1000", 6));
      await expect(escrow.connect(recipient).release(escrowId))
        .to.be.revertedWithCustomError(escrow, "EscrowNotPending");
    });

    it("rejects unknown IDs and prevents release after a completed lifecycle", async function () {
      const { sender, recipient, escrow } = await deployFixture();
      await expect(escrow.connect(sender).cancelAndReclaim(77))
        .to.be.revertedWithCustomError(escrow, "EscrowNotFound").withArgs(77);
      await expect(escrow.connect(recipient).release(77))
        .to.be.revertedWithCustomError(escrow, "EscrowNotFound").withArgs(77);
      const { escrowId, releaseAt } = await createStandardEscrow(escrow, sender, recipient);
      await movePast(releaseAt);
      await escrow.connect(recipient).release(escrowId);
      await expect(escrow.connect(recipient).release(escrowId))
        .to.be.revertedWithCustomError(escrow, "EscrowNotPending");
      await expect(escrow.connect(sender).cancelAndReclaim(escrowId))
        .to.be.revertedWithCustomError(escrow, "EscrowNotPending");
    });
  });

  describe("trusted guardian approvals", function () {
    it("requires a configured guardian for critical escrows and snapshots that guardian", async function () {
      const { sender, recipient, guardian, stranger, escrow } = await deployFixture();
      await expect(escrow.connect(sender).createEscrow(recipient.address, paymentAmount, true))
        .to.be.revertedWithCustomError(escrow, "GuardianNotConfigured").withArgs(sender.address);
      await expect(escrow.connect(sender).setTrustedGuardian(ethers.ZeroAddress))
        .to.emit(escrow, "TrustedGuardianUpdated").withArgs(sender.address, ethers.ZeroAddress, ethers.ZeroAddress);
      await expect(escrow.connect(sender).setTrustedGuardian(sender.address))
        .to.be.revertedWithCustomError(escrow, "InvalidGuardian").withArgs(sender.address);
      await expect(escrow.connect(sender).setTrustedGuardian(guardian.address))
        .to.emit(escrow, "TrustedGuardianUpdated").withArgs(sender.address, ethers.ZeroAddress, guardian.address);
      const createTx = await escrow.connect(sender).createEscrow(recipient.address, paymentAmount, true);
      await expect(createTx).to.emit(escrow, "EscrowCreated");

      await escrow.connect(sender).setTrustedGuardian(stranger.address);
      const escrowRecord = await escrow.escrows(0);
      expect(escrowRecord.guardian).to.equal(guardian.address);
      expect(escrowRecord.requiresGuardian).to.equal(true);
      expect(escrowRecord.guardianApproved).to.equal(false);
    });

    it("allows only the snapshotted guardian to approve once, then recipient releases after expiry", async function () {
      const { sender, recipient, guardian, stranger, token, escrow } = await deployFixture();
      await escrow.connect(sender).setTrustedGuardian(guardian.address);
      const tx = await escrow.connect(sender).createEscrow(recipient.address, paymentAmount, true);
      const receipt = await tx.wait();
      const created = receipt.logs.map((log) => {
        try { return escrow.interface.parseLog(log); } catch { return null; }
      }).find((parsed) => parsed?.name === "EscrowCreated");
      const escrowId = created.args.escrowId;
      const releaseAt = created.args.releaseAt;

      await expect(escrow.connect(stranger).approveByGuardian(escrowId))
        .to.be.revertedWithCustomError(escrow, "NotAssignedGuardian").withArgs(stranger.address, escrowId);
      await expect(escrow.connect(sender).approveByGuardian(escrowId))
        .to.be.revertedWithCustomError(escrow, "NotAssignedGuardian").withArgs(sender.address, escrowId);
      await expect(escrow.connect(recipient).approveByGuardian(escrowId))
        .to.be.revertedWithCustomError(escrow, "NotAssignedGuardian").withArgs(recipient.address, escrowId);
      await expect(escrow.connect(recipient).release(escrowId))
        .to.be.revertedWithCustomError(escrow, "HoldPeriodActive");
      await movePast(releaseAt);
      await expect(escrow.connect(recipient).release(escrowId))
        .to.be.revertedWithCustomError(escrow, "GuardianApprovalRequired").withArgs(escrowId);

      await expect(escrow.connect(guardian).approveByGuardian(escrowId))
        .to.emit(escrow, "GuardianApproved").withArgs(escrowId, guardian.address);
      await expect(escrow.connect(guardian).approveByGuardian(escrowId))
        .to.be.revertedWithCustomError(escrow, "GuardianAlreadyApproved").withArgs(escrowId);
      await expect(escrow.connect(recipient).release(escrowId))
        .to.emit(escrow, "EscrowReleased").withArgs(escrowId, recipient.address, paymentAmount);
      expect(await token.balanceOf(recipient.address)).to.equal(paymentAmount);
    });

    it("does not accept guardian approval for noncritical escrows", async function () {
      const { sender, recipient, guardian, escrow } = await deployFixture();
      await escrow.connect(sender).setTrustedGuardian(guardian.address);
      const { escrowId } = await createStandardEscrow(escrow, sender, recipient);
      await expect(escrow.connect(guardian).approveByGuardian(escrowId))
        .to.be.revertedWithCustomError(escrow, "NotAssignedGuardian");
    });

    it("cannot approve an unknown or already completed escrow", async function () {
      const { sender, recipient, guardian, escrow } = await deployFixture();
      await expect(escrow.connect(guardian).approveByGuardian(0))
        .to.be.revertedWithCustomError(escrow, "EscrowNotFound");
      await escrow.connect(sender).setTrustedGuardian(guardian.address);
      const { escrowId } = await createStandardEscrow(escrow, sender, recipient);
      await escrow.connect(sender).cancelAndReclaim(escrowId);
      await expect(escrow.connect(guardian).approveByGuardian(escrowId))
        .to.be.revertedWithCustomError(escrow, "EscrowNotPending");
    });
  });

  describe("emergency outgoing freeze", function () {
    it("freezes only the caller's new escrows and requires the same sender to unfreeze", async function () {
      const { sender, otherSender, recipient, stranger, escrow } = await deployFixture();
      await escrow.connect(stranger).freezeOutgoing();
      expect(await escrow.outgoingFrozen(stranger.address)).to.equal(true);
      expect(await escrow.outgoingFrozen(sender.address)).to.equal(false);
      await escrow.connect(stranger).unfreezeOutgoing();

      await expect(escrow.connect(sender).freezeOutgoing())
        .to.emit(escrow, "OutgoingFrozen").withArgs(sender.address);
      expect(await escrow.outgoingFrozen(sender.address)).to.equal(true);
      expect(await escrow.outgoingFrozen(otherSender.address)).to.equal(false);

      await expect(escrow.connect(stranger).unfreezeOutgoing())
        .to.be.revertedWithCustomError(escrow, "NotFrozen").withArgs(stranger.address);
      await expect(escrow.connect(sender).freezeOutgoing())
        .to.be.revertedWithCustomError(escrow, "AlreadyFrozen").withArgs(sender.address);
      await expect(escrow.connect(sender).createEscrow(recipient.address, paymentAmount, false))
        .to.be.revertedWithCustomError(escrow, "OutgoingIsFrozen").withArgs(sender.address);

      await expect(escrow.connect(otherSender).createEscrow(recipient.address, paymentAmount, false))
        .to.emit(escrow, "EscrowCreated");
      await expect(escrow.connect(sender).unfreezeOutgoing())
        .to.emit(escrow, "OutgoingUnfrozen").withArgs(sender.address);
      expect(await escrow.outgoingFrozen(sender.address)).to.equal(false);
    });

    it("keeps cancellation and recovery available while a sender is frozen", async function () {
      const { sender, recipient, token, escrow } = await deployFixture();
      const { escrowId } = await createStandardEscrow(escrow, sender, recipient);
      await escrow.connect(sender).freezeOutgoing();
      await escrow.connect(sender).cancelAndReclaim(escrowId);
      expect((await escrow.escrows(escrowId)).status).to.equal(2);
      expect(await token.balanceOf(sender.address)).to.equal(ethers.parseUnits("1000", 6));
    });
  });
});
