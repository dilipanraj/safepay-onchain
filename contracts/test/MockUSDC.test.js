const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("MockUSDC", function () {
  async function deployToken() {
    const Token = await ethers.getContractFactory("MockUSDC");
    return Token.deploy();
  }

  async function advanceOneDay() {
    await ethers.provider.send("evm_increaseTime", [24 * 60 * 60]);
    await ethers.provider.send("evm_mine", []);
  }

  it("has the expected ERC-20 metadata and six decimal units", async function () {
    const token = await deployToken();
    expect(await token.name()).to.equal("Mock USDC");
    expect(await token.symbol()).to.equal("USDC");
    expect(await token.decimals()).to.equal(6);
    expect(await token.totalSupply()).to.equal(0);
    expect(await token.FAUCET_AMOUNT()).to.equal(ethers.parseUnits("1000", 6));
  });

  it("mints the fixed faucet amount and emits Mint and ERC-20 Transfer", async function () {
    const [account] = await ethers.getSigners();
    const token = await deployToken();

    await expect(token.connect(account).faucet())
      .to.emit(token, "Mint").withArgs(account.address, ethers.parseUnits("1000", 6))
      .and.to.emit(token, "Transfer").withArgs(ethers.ZeroAddress, account.address, ethers.parseUnits("1000", 6));
    expect(await token.balanceOf(account.address)).to.equal(ethers.parseUnits("1000", 6));
    expect(await token.faucetMinted(account.address)).to.equal(ethers.parseUnits("1000", 6));
  });

  it("enforces a per-wallet cooldown and allows another wallet to claim", async function () {
    const [first, second] = await ethers.getSigners();
    const token = await deployToken();
    await token.connect(first).faucet();

    const lastClaim = await token.lastFaucetAt(first.address);
    await expect(token.connect(first).faucet())
      .to.be.revertedWithCustomError(token, "FaucetCooldownActive")
      .withArgs(lastClaim + 24n * 60n * 60n);

    await expect(token.connect(second).faucet()).to.emit(token, "Mint");
    expect(await token.balanceOf(second.address)).to.equal(ethers.parseUnits("1000", 6));
  });

  it("enforces the lifetime mint cap for each wallet", async function () {
    const [first, second] = await ethers.getSigners();
    const token = await deployToken();

    for (let claim = 0; claim < 10; claim += 1) {
      await token.connect(first).faucet();
      if (claim < 9) await advanceOneDay();
    }
    await advanceOneDay();
    expect(await token.faucetMinted(first.address)).to.equal(await token.MAX_FAUCET_MINT());
    expect(await token.balanceOf(first.address)).to.equal(ethers.parseUnits("10000", 6));
    await expect(token.connect(first).faucet())
      .to.be.revertedWithCustomError(token, "FaucetLimitReached")
      .withArgs(first.address, await token.MAX_FAUCET_MINT());

    await expect(token.connect(second).faucet()).to.emit(token, "Mint");
    expect(await token.faucetMinted(second.address)).to.equal(ethers.parseUnits("1000", 6));
  });

  it("does not expose an unrestricted mint function", async function () {
    const token = await deployToken();
    const exposesMint = token.interface.fragments.some(
      (fragment) => fragment.type === "function" && fragment.name === "mint"
    );
    expect(exposesMint).to.equal(false);
  });
});
