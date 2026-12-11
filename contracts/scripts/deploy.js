const path = require("node:path");
const { artifacts, ethers } = require("hardhat");
const { writeDeploymentOutputs } = require("./write-deployment-config");

const BASE_SEPOLIA_CHAIN_ID = 84532n;
const LOCAL_CHAIN_ID = 31337n;

async function main() {
  const network = await ethers.provider.getNetwork();
  if (network.chainId !== BASE_SEPOLIA_CHAIN_ID && network.chainId !== LOCAL_CHAIN_ID) {
    throw new Error(`Refusing deployment: expected Base Sepolia (84532) or Hardhat localhost (31337), got chain ${network.chainId}`);
  }

  const [deployer] = await ethers.getSigners();
  if (!deployer) throw new Error("No deployer configured. Set DEPLOYER_PRIVATE_KEY in the root .env file.");

  console.log(`Deploying SafePay contracts to Base Sepolia from ${deployer.address}...`);

  const tokenFactory = await ethers.getContractFactory("MockUSDC", deployer);
  const token = await tokenFactory.deploy();
  const tokenReceipt = await token.deploymentTransaction().wait();

  const escrowFactory = await ethers.getContractFactory("SafeEscrow", deployer);
  const escrow = await escrowFactory.deploy(await token.getAddress());
  const escrowReceipt = await escrow.deploymentTransaction().wait();

  const output = {
    network: network.chainId === LOCAL_CHAIN_ID ? "localhost" : "baseSepolia",
    chainId: Number(network.chainId),
    deployer: deployer.address,
    contracts: {
      MockUSDC: {
        address: await token.getAddress(),
        deploymentTransaction: tokenReceipt.hash,
        abi: (await artifacts.readArtifact("MockUSDC")).abi,
      },
      SafeEscrow: {
        address: await escrow.getAddress(),
        deploymentTransaction: escrowReceipt.hash,
        abi: (await artifacts.readArtifact("SafeEscrow")).abi,
      },
    },
  };

  const files = await writeDeploymentOutputs(output);

  console.log(JSON.stringify({
    network: output.network,
    chainId: output.chainId,
    deployer: output.deployer,
    contracts: {
      MockUSDC: { address: output.contracts.MockUSDC.address, deploymentTransaction: tokenReceipt.hash },
      SafeEscrow: { address: output.contracts.SafeEscrow.address, deploymentTransaction: escrowReceipt.hash },
    },
    deploymentDetailsFile: path.relative(path.resolve(__dirname, "../.."), files.deploymentPath),
    frontendContractsConfig: path.relative(path.resolve(__dirname, "../.."), files.frontendConfigPath),
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
