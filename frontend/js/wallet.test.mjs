import assert from "node:assert/strict";
import test from "node:test";

const BASE_SEPOLIA = "0x14a34";
const HARDHAT_LOCAL = "0x7a69";
const ACCOUNT = "0x1111111111111111111111111111111111111111";

class MockBrowserProvider {
  constructor(injected) {
    this.injected = injected;
  }

  async getNetwork() {
    const chainId = this.injected.reportedChainId
      ?? await this.injected.request({ method: "eth_chainId" });
    return { chainId: BigInt(chainId) };
  }

  async getSigner(account) {
    return { getAddress: async () => account ?? ACCOUNT };
  }
}

globalThis.ethers = {
  BrowserProvider: MockBrowserProvider,
  isAddress: (value) => typeof value === "string" && /^0x[0-9a-fA-F]{40}$/.test(value),
  getAddress: (value) => value,
};

const wallet = await import("./wallet.js");

function installWalletProvider({
  chainId = "0x1",
  reportedChainId,
  accounts = [ACCOUNT],
  rejectAccounts,
  rejectSwitch,
  unknownChain = false,
} = {}) {
  const calls = [];
  let unknownChainPending = unknownChain;
  const ethereum = {
    chainId,
    reportedChainId,
    calls,
    async request({ method, params }) {
      calls.push({ method, params });
      if (method === "eth_chainId") return this.chainId;
      if (method === "eth_accounts") return accounts;
      if (method === "eth_requestAccounts") {
        if (rejectAccounts) throw rejectAccounts;
        return accounts;
      }
      if (method === "wallet_switchEthereumChain") {
        if (unknownChainPending) {
          unknownChainPending = false;
          throw { code: 4902, message: "Unknown chain" };
        }
        if (rejectSwitch) throw rejectSwitch;
        this.chainId = params[0].chainId;
        return null;
      }
      if (method === "wallet_addEthereumChain") return null;
      throw new Error(`Unexpected wallet RPC: ${method}`);
    },
  };
  globalThis.window = { ethereum };
  return ethereum;
}

test("detects Base Sepolia without prompting the wallet", async () => {
  const ethereum = installWalletProvider({ chainId: BASE_SEPOLIA });
  assert.deepEqual(await wallet.checkBaseSepoliaNetwork(), { isBaseSepolia: true, chainId: 84532 });
  assert.deepEqual(ethereum.calls.map((call) => call.method), ["eth_chainId"]);
});

test("switches a connected wallet to Base Sepolia and connects the selected account", async () => {
  const ethereum = installWalletProvider({ chainId: "0x1" });
  const connection = await wallet.connectWallet();
  assert.equal(connection.address, ACCOUNT);
  assert.equal(connection.chainId, 84532);
  assert.deepEqual(ethereum.calls.map((call) => call.method), [
    "eth_requestAccounts", "eth_chainId", "wallet_switchEthereumChain", "eth_chainId",
  ]);
});

test("keeps a connected wallet on supported Hardhat localhost and verifies chain 31337", async () => {
  const ethereum = installWalletProvider({ chainId: HARDHAT_LOCAL });
  const connection = await wallet.connectWallet();
  assert.equal(connection.chainId, 31337);
  assert.equal((await wallet.checkSupportedNetwork()).isSupported, true);
  assert.ok(ethereum.calls.some((call) => call.method === "eth_chainId"));
});

test("adds Base Sepolia if switching returns unknown-chain error", async () => {
  const ethereum = installWalletProvider({ chainId: "0x1", unknownChain: true });
  await wallet.ensureBaseSepolia();
  assert.deepEqual(ethereum.calls.map((call) => call.method), [
    "eth_chainId", "wallet_switchEthereumChain", "wallet_addEthereumChain",
    "wallet_switchEthereumChain", "eth_chainId",
  ]);
  const addCall = ethereum.calls.find((call) => call.method === "wallet_addEthereumChain");
  assert.equal(addCall.params[0].chainId, BASE_SEPOLIA);
});

test("reports a wrong network if the provider remains on another chain after switch", async () => {
  installWalletProvider({ chainId: BASE_SEPOLIA, reportedChainId: "0x1" });
  await assert.rejects(wallet.ensureBaseSepolia(), (error) => {
    assert.ok(error instanceof wallet.WalletError);
    assert.equal(error.code, "WRONG_NETWORK");
    return true;
  });
});

test("preserves MetaMask rejection when the user rejects account access", async () => {
  const rejection = Object.assign(new Error("User rejected request"), { code: 4001 });
  installWalletProvider({ rejectAccounts: rejection });
  await assert.rejects(wallet.connectWallet(), (error) => error === rejection);
});

test("preserves MetaMask rejection when the user rejects network switching", async () => {
  const rejection = Object.assign(new Error("User rejected request"), { code: 4001 });
  installWalletProvider({ chainId: "0x1", rejectSwitch: rejection });
  await assert.rejects(wallet.ensureBaseSepolia(), (error) => error === rejection);
});

test("reports empty and malformed account state clearly", async () => {
  installWalletProvider({ accounts: [] });
  await assert.rejects(wallet.connectWallet(), (error) => {
    assert.equal(error.code, "NO_ACCOUNT");
    return true;
  });
  assert.equal(await wallet.getConnectedAddress(), null);
});

test("rejects malformed recipient and contract addresses before sending wallet calls", async () => {
  const ethereum = installWalletProvider({ chainId: BASE_SEPOLIA });
  assert.throws(() => wallet.configureContractAddresses({ mockUsdc: "not-an-address" }), (error) => {
    assert.equal(error.code, "INVALID_CONTRACT_ADDRESS");
    return true;
  });
  await assert.rejects(wallet.createEscrow("0x1234", "1.00"), (error) => {
    assert.equal(error.code, "INVALID_RECIPIENT");
    return true;
  });
  assert.equal(ethereum.calls.length, 0);
});
