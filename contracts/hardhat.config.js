const path = require("node:path");
const dotenv = require("dotenv");

// Prefer contracts/.env for contract operations; root .env remains supported.
dotenv.config({ path: path.join(__dirname, ".env") });
dotenv.config({ path: path.join(__dirname, "..", ".env") });
require("@nomicfoundation/hardhat-toolbox");

const { subtask } = require("hardhat/config");
const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require("hardhat/builtin-tasks/task-names");
const { BASE_SEPOLIA_RPC_URL, DEPLOYER_PRIVATE_KEY } = process.env;
const validDeployerKey = /^(?:0x)?[0-9a-fA-F]{64}$/.test(DEPLOYER_PRIVATE_KEY || "")
  ? (DEPLOYER_PRIVATE_KEY.startsWith("0x") ? DEPLOYER_PRIVATE_KEY : `0x${DEPLOYER_PRIVATE_KEY}`)
  : null;

// Use Hardhat's lockfile-pinned solc-js package so builds do not need a compiler download.
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD).setAction(async ({ solcVersion }, hre, runSuper) => {
  if (solcVersion === "0.8.26") {
    return {
      compilerPath: require.resolve("solc/soljson.js"),
      isSolcJs: true,
      version: solcVersion,
      longVersion: require("solc").version(),
    };
  }
  return runSuper();
});

module.exports = {
  solidity: {
    version: "0.8.26",
    settings: { optimizer: { enabled: true, runs: 200 } }
  },
  networks: {
    baseSepolia: {
      url: BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org",
      chainId: 84532,
      accounts: validDeployerKey ? [validDeployerKey] : []
    },
    localhost: { url: "http://127.0.0.1:8545", chainId: 31337 }
  }
};
