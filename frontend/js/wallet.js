/**
 * Browser wallet + SafePay contract helpers for ethers v6.
 * Load this file as an ES module. Contract addresses come from a verified deployment;
 * none are hard-coded because SafePay has not been deployed yet.
 */
const ethers = globalThis.ethers?.BrowserProvider
  ? globalThis.ethers
  : (await import("https://cdn.jsdelivr.net/npm/ethers@6.17.0/+esm")).ethers;
import deploymentConfig from "./contracts.config.js";
import localDeploymentConfig from "./contracts.local.config.js";

export const BASE_SEPOLIA_CHAIN_ID = 84532;
export const BASE_SEPOLIA_CHAIN_ID_HEX = "0x14a34";
export const HARDHAT_CHAIN_ID = 31337;
export const HARDHAT_CHAIN_ID_HEX = "0x7a69";
export const MOCK_USDC_DECIMALS = 6;

const BASE_SEPOLIA_PARAMETERS = {
  chainId: BASE_SEPOLIA_CHAIN_ID_HEX,
  chainName: "Base Sepolia",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: ["https://sepolia.base.org"],
  blockExplorerUrls: ["https://sepolia.basescan.org"],
};
const HARDHAT_PARAMETERS = {
  chainId: HARDHAT_CHAIN_ID_HEX,
  chainName: "Hardhat Local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: ["http://127.0.0.1:8545"],
};

const MOCK_USDC_ABI = [
  "function name() view returns (string)",
  "function symbol() view returns (string)",
  "function decimals() view returns (uint8)",
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
  "function faucet()",
  "error FaucetCooldownActive(uint256 availableAt)",
  "error FaucetLimitReached(address account, uint256 lifetimeLimit)",
  "event Mint(address indexed account, uint256 amount)",
];

const SAFE_ESCROW_ABI = [
  "function setTrustedGuardian(address newGuardian)",
  "function trustedGuardianOf(address sender) view returns (address)",
  "function createEscrow(address recipient, uint256 amount, bool requiresGuardian) returns (uint256 escrowId)",
  "function cancelAndReclaim(uint256 escrowId)",
  "function release(uint256 escrowId)",
  "function approveByGuardian(uint256 escrowId)",
  "function freezeOutgoing()",
  "function unfreezeOutgoing()",
  "function outgoingFrozen(address sender) view returns (bool)",
  "function holdDuration() view returns (uint64)",
  "function escrows(uint256 escrowId) view returns (address sender, address recipient, address guardian, uint256 amount, uint64 releaseAt, uint8 status, bool requiresGuardian, bool guardianApproved)",
  "event EscrowCreated(uint256 indexed escrowId, address indexed sender, address indexed recipient, uint256 amount, uint64 releaseAt, address guardian, bool requiresGuardian)",
];

let activeChainId = BASE_SEPOLIA_CHAIN_ID;
let overrides = {};

function contractsForChain(chainId = activeChainId) {
  return chainId === BASE_SEPOLIA_CHAIN_ID ? deploymentConfig?.contracts ?? {} : localDeploymentConfig?.contracts ?? {};
}

function addressFor(name) {
  const configName = name === "mockUsdc" ? "MockUSDC" : "SafeEscrow";
  return overrides[`${activeChainId}:${name}`]
    || contractsForChain()[configName]?.address
    || (activeChainId === BASE_SEPOLIA_CHAIN_ID ? deploymentConfig?.contracts?.[configName]?.address : "")
    || "";
}

export class WalletError extends Error {
  constructor(message, code = "WALLET_ERROR") {
    super(message);
    this.name = "WalletError";
    this.code = code;
  }
}

export function configureContractAddresses({ mockUsdc, safeEscrow }) {
  for (const [name, address] of Object.entries({ mockUsdc, safeEscrow })) {
    if (address && !ethers.isAddress(address)) {
      throw new WalletError(`Invalid ${name} contract address.`, "INVALID_CONTRACT_ADDRESS");
    }
  }
  if (mockUsdc) overrides[`${activeChainId}:mockUsdc`] = mockUsdc;
  if (safeEscrow) overrides[`${activeChainId}:safeEscrow`] = safeEscrow;
  return getContractAddresses();
}

export function getContractAddresses() {
  return { mockUsdc: addressFor("mockUsdc"), safeEscrow: addressFor("safeEscrow") };
}

export function getDeploymentConfig() {
  return deploymentConfig;
}

function getInjectedProvider() {
  if (typeof window === "undefined" || !window.ethereum) {
    throw new WalletError("MetaMask or another EIP-1193 wallet was not found.", "WALLET_NOT_FOUND");
  }
  return window.ethereum;
}

function isUnknownChainError(error) {
  return error?.code === 4902 || error?.data?.originalError?.code === 4902;
}

export async function checkBaseSepoliaNetwork() {
  const chainId = await getInjectedProvider().request({ method: "eth_chainId" });
  return {
    isBaseSepolia: BigInt(chainId) === BigInt(BASE_SEPOLIA_CHAIN_ID),
    chainId: Number(BigInt(chainId)),
  };
}

export async function checkSupportedNetwork() {
  const chainId = Number(BigInt(await getInjectedProvider().request({ method: "eth_chainId" })));
  return { isSupported: chainId === BASE_SEPOLIA_CHAIN_ID || chainId === HARDHAT_CHAIN_ID, chainId };
}

/** Switches to Base Sepolia, adding its public network details if the wallet has not seen it. */
export async function ensureBaseSepolia() {
  return ensureSupportedNetwork(BASE_SEPOLIA_CHAIN_ID);
}

export async function ensureSupportedNetwork(targetChainId) {
  const injected = getInjectedProvider();
  let chainId = targetChainId;
  const current = Number(BigInt(await injected.request({ method: "eth_chainId" })));
  if (chainId == null) {
    chainId = current === HARDHAT_CHAIN_ID || current === BASE_SEPOLIA_CHAIN_ID
      ? current
      : Number(globalThis.localStorage?.getItem("safepay_chain_id") || BASE_SEPOLIA_CHAIN_ID);
  }
  const params = chainId === HARDHAT_CHAIN_ID ? HARDHAT_PARAMETERS : BASE_SEPOLIA_PARAMETERS;
  if (chainId !== BASE_SEPOLIA_CHAIN_ID && chainId !== HARDHAT_CHAIN_ID) {
    throw new WalletError(`Unsupported SafePay network ${chainId}.`, "UNSUPPORTED_NETWORK");
  }
  if (current !== chainId) {
    try {
      await injected.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: params.chainId }],
      });
    } catch (error) {
      if (!isUnknownChainError(error)) throw error;
      await injected.request({ method: "wallet_addEthereumChain", params: [params] });
      await injected.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: params.chainId }],
      });
    }
  }

  activeChainId = chainId;
  const provider = new ethers.BrowserProvider(injected);
  const network = await provider.getNetwork();
  if (network.chainId !== BigInt(chainId)) {
    throw new WalletError(`Wallet is not connected to chain ${chainId}.`, "WRONG_NETWORK");
  }
  return provider;
}

/** Connect and retain a supported current network, defaulting unsupported networks to Base Sepolia. */
export async function connectWallet() {
  const injected = getInjectedProvider();
  const accounts = await injected.request({ method: "eth_requestAccounts" });
  if (!Array.isArray(accounts) || accounts.length === 0) {
    throw new WalletError("No wallet account was selected.", "NO_ACCOUNT");
  }
  const provider = await ensureSupportedNetwork();
  const chainId = activeChainId;
  const signer = await provider.getSigner(accounts[0]);
  return {
    address: await signer.getAddress(),
    chainId,
    provider,
    signer,
  };
}

export async function getConnectedAddress() {
  const injected = getInjectedProvider();
  const accounts = await injected.request({ method: "eth_accounts" });
  return accounts?.[0] ? ethers.getAddress(accounts[0]) : null;
}

async function getSigner() {
  const provider = await ensureSupportedNetwork();
  return provider.getSigner();
}

function requireAddress(name, address) {
  if (!address || !ethers.isAddress(address)) {
    throw new WalletError(`Configure a valid ${name} contract address first.`, "CONTRACT_ADDRESS_MISSING");
  }
  return ethers.getAddress(address);
}

async function getUsdcContract() {
  const config = contractsForChain().MockUSDC ?? {};
  const address = requireAddress("MockUSDC", addressFor("mockUsdc"));
  const abi = config.abi?.length ? config.abi : MOCK_USDC_ABI;
  return new ethers.Contract(address, abi, await getSigner());
}

async function getEscrowContract() {
  const config = contractsForChain().SafeEscrow ?? {};
  const address = requireAddress("SafeEscrow", addressFor("safeEscrow"));
  const abi = config.abi?.length ? config.abi : SAFE_ESCROW_ABI;
  return new ethers.Contract(address, abi, await getSigner());
}

async function waitForTransaction(transaction) {
  const receipt = await transaction.wait();
  if (!receipt) throw new WalletError("The wallet transaction was not confirmed.", "TRANSACTION_NOT_MINED");
  return receipt;
}

function formatEscrowCreated(receipt, contract) {
  for (const log of receipt.logs) {
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === "EscrowCreated") {
        return {
          escrowId: parsed.args.escrowId,
          sender: parsed.args.sender,
          recipient: parsed.args.recipient,
          releaseAt: Number(parsed.args.releaseAt),
          transactionHash: receipt.hash,
          receipt,
        };
      }
    } catch {
      // Ignore logs emitted by the token or unrelated contracts.
    }
  }
  return { escrowId: null, transactionHash: receipt.hash, receipt };
}

export async function getMockUsdcBalance(account) {
  const contract = await getUsdcContract();
  const owner = account ? ethers.getAddress(account) : await (await getSigner()).getAddress();
  const [rawBalance, decimals] = await Promise.all([contract.balanceOf(owner), contract.decimals()]);
  return { account: owner, rawBalance, decimals: Number(decimals), formatted: ethers.formatUnits(rawBalance, decimals) };
}

export async function requestMockUsdcFaucet() {
  const token = await getUsdcContract();
  try { return await waitForTransaction(await token.faucet()); }
  catch (error) {
    let parsed = null;
    try { if (error?.data) parsed = token.interface.parseError(error.data); } catch { /* Preserve the wallet's original error. */ }
    if (parsed?.name === "FaucetCooldownActive") throw new WalletError(`Faucet cooldown active. Try again after ${new Date(Number(parsed.args.availableAt) * 1000).toLocaleString()}.`, "FAUCET_COOLDOWN");
    if (parsed?.name === "FaucetLimitReached") throw new WalletError("This wallet reached its lifetime MockUSDC faucet limit.", "FAUCET_LIMIT");
    throw error;
  }
}

export const claimFaucet = requestMockUsdcFaucet;

export async function approveMockUsdc(spender, amount) {
  const token = await getUsdcContract();
  const approvedSpender = ethers.getAddress(spender);
  const rawAmount = ethers.parseUnits(String(amount), MOCK_USDC_DECIMALS);
  return waitForTransaction(await token.approve(approvedSpender, rawAmount));
}

export async function approveSafeEscrow(amount) {
  const escrowAddress = requireAddress("SafeEscrow", addressFor("safeEscrow"));
  return approveMockUsdc(escrowAddress, amount);
}

export async function setTrustedGuardian(guardianAddress) {
  const escrow = await getEscrowContract();
  return waitForTransaction(await escrow.setTrustedGuardian(ethers.getAddress(guardianAddress)));
}

export async function getTrustedGuardian(senderAddress) {
  const escrow = await getEscrowContract();
  return escrow.trustedGuardianOf(ethers.getAddress(senderAddress));
}

export async function createEscrow(recipientAddress, amount, { requiresGuardian = false } = {}) {
  if (!ethers.isAddress(recipientAddress)) {
    throw new WalletError("Enter a valid recipient address.", "INVALID_RECIPIENT");
  }
  const escrow = await getEscrowContract();
  const rawAmount = ethers.parseUnits(String(amount), MOCK_USDC_DECIMALS);
  const receipt = await waitForTransaction(
    await escrow.createEscrow(ethers.getAddress(recipientAddress), rawAmount, Boolean(requiresGuardian)),
  );
  return formatEscrowCreated(receipt, escrow);
}

export async function cancelAndReclaim(escrowId) {
  const escrow = await getEscrowContract();
  return waitForTransaction(await escrow.cancelAndReclaim(BigInt(escrowId)));
}

export async function releaseEscrow(escrowId) {
  const escrow = await getEscrowContract();
  return waitForTransaction(await escrow.release(BigInt(escrowId)));
}

export async function approveEscrowByGuardian(escrowId) {
  const escrow = await getEscrowContract();
  return waitForTransaction(await escrow.approveByGuardian(BigInt(escrowId)));
}

export async function getEscrow(escrowId) {
  const escrow = await getEscrowContract();
  const record = await escrow.escrows(BigInt(escrowId));
  return {
    sender: record.sender,
    recipient: record.recipient,
    guardian: record.guardian,
    amount: record.amount,
    amountFormatted: ethers.formatUnits(record.amount, MOCK_USDC_DECIMALS),
    releaseAt: Number(record.releaseAt),
    status: ["PENDING", "RELEASED", "CANCELLED"][Number(record.status)] ?? "UNKNOWN",
    requiresGuardian: record.requiresGuardian,
    guardianApproved: record.guardianApproved,
  };
}

export async function isOutgoingFrozen(account) {
  const escrow = await getEscrowContract();
  const owner = account ? ethers.getAddress(account) : await (await getSigner()).getAddress();
  return escrow.outgoingFrozen(owner);
}

export async function freezeOutgoing() {
  const escrow = await getEscrowContract();
  return waitForTransaction(await escrow.freezeOutgoing());
}

export async function unfreezeOutgoing() {
  const escrow = await getEscrowContract();
  return waitForTransaction(await escrow.unfreezeOutgoing());
}
