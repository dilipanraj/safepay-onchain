const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const test = require("node:test");
const { Interface } = require("ethers");
const { renderFrontendConfig, validateDeployment, writeDeploymentOutputs } = require("./write-deployment-config");

const tokenArtifact = require("../artifacts/contracts/MockUSDC.sol/MockUSDC.json");
const escrowArtifact = require("../artifacts/contracts/SafeEscrow.sol/SafeEscrow.json");

function sampleDeployment() {
  return {
    network: "baseSepolia",
    chainId: 84532,
    deployer: "0x1111111111111111111111111111111111111111",
    contracts: {
      MockUSDC: {
        address: "0x2222222222222222222222222222222222222222",
        deploymentTransaction: `0x${"a".repeat(64)}`,
        abi: tokenArtifact.abi,
      },
      SafeEscrow: {
        address: "0x3333333333333333333333333333333333333333",
        deploymentTransaction: `0x${"b".repeat(64)}`,
        abi: escrowArtifact.abi,
      },
    },
  };
}

test("deployment artifacts expose every function used by wallet.js", () => {
  const token = new Interface(tokenArtifact.abi);
  const escrow = new Interface(escrowArtifact.abi);
  const tokenFunctions = ["faucet()", "balanceOf(address)", "approve(address,uint256)", "decimals()"];
  const escrowFunctions = [
    "setTrustedGuardian(address)", "trustedGuardianOf(address)",
    "createEscrow(address,uint256,bool)", "cancelAndReclaim(uint256)",
    "release(uint256)", "approveByGuardian(uint256)", "freezeOutgoing()",
    "unfreezeOutgoing()", "outgoingFrozen(address)", "holdDuration()", "escrows(uint256)",
  ];

  for (const signature of tokenFunctions) assert.ok(token.getFunction(signature), `Missing MockUSDC ${signature}`);
  for (const signature of escrowFunctions) assert.ok(escrow.getFunction(signature), `Missing SafeEscrow ${signature}`);
});

test("writes matching address and ABI data to JSON and the wallet config module", async (context) => {
  const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), "safepay-deployment-config-"));
  context.after(() => fs.rm(projectRoot, { recursive: true, force: true }));
  const deployment = sampleDeployment();
  const paths = await writeDeploymentOutputs(deployment, { projectRoot });

  const savedDeployment = JSON.parse(await fs.readFile(paths.deploymentPath, "utf8"));
  assert.equal(savedDeployment.contracts.MockUSDC.address, deployment.contracts.MockUSDC.address);
  assert.deepEqual(savedDeployment.contracts.SafeEscrow.abi, deployment.contracts.SafeEscrow.abi);

  const moduleSource = await fs.readFile(paths.frontendConfigPath, "utf8");
  const syntaxCheck = spawnSync(process.execPath, ["--input-type=module", "--check"], {
    input: moduleSource,
    encoding: "utf8",
  });
  assert.equal(syntaxCheck.status, 0, syntaxCheck.stderr);
  assert.match(moduleSource, new RegExp(deployment.contracts.MockUSDC.address));
  assert.match(moduleSource, new RegExp(deployment.contracts.SafeEscrow.address));
  assert.match(moduleSource, /"name": "EscrowCreated"/);
});

test("rejects wrong-chain or incomplete deployment records", () => {
  const deployment = sampleDeployment();
  assert.throws(() => validateDeployment({ ...deployment, chainId: 8453 }), /Base Sepolia/);
  assert.throws(() => renderFrontendConfig({
    ...deployment,
    contracts: { ...deployment.contracts, SafeEscrow: { address: "", abi: [] } },
  }), /SafeEscrow deployment output has an invalid address/);
});

test("writes localhost deployments to the dedicated 31337 wallet config", async (context) => {
  const projectRoot = await fs.mkdtemp(path.join(os.tmpdir(), "safepay-local-deployment-"));
  context.after(() => fs.rm(projectRoot, { recursive: true, force: true }));
  const local = { ...sampleDeployment(), network: "localhost", chainId: 31337 };
  const paths = await writeDeploymentOutputs(local, { projectRoot });
  assert.match(paths.deploymentPath, /localhost\.json$/);
  assert.match(paths.frontendConfigPath, /contracts\.local\.config\.js$/);
  const source = await fs.readFile(paths.frontendConfigPath, "utf8");
  assert.match(source, /"chainId": 31337/);
  assert.match(source, new RegExp(local.contracts.SafeEscrow.address));
});
