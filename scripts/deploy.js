const fs = require("fs");
const path = require("path");
const hre = require("hardhat");

async function main() {
  const { ethers, network } = hre;
  const [deployer] = await ethers.getSigners();
  console.log(`Network : ${network.name}`);
  console.log(`Deployer: ${deployer.address}`);

  const ticket = await ethers.deployContract("EventTicket", [deployer.address]);
  await ticket.waitForDeployment();
  const ticketAddr = await ticket.getAddress();
  console.log(`EventTicket       : ${ticketAddr}`);

  const market = await ethers.deployContract("TicketMarketplace", [ticketAddr]);
  await market.waitForDeployment();
  const marketAddr = await market.getAddress();
  console.log(`TicketMarketplace : ${marketAddr}`);

  await (await ticket.setMarketplace(marketAddr)).wait();
  console.log("Da lien ket marketplace vao EventTicket");

  // Luu dia chi + ABI de frontend su dung
  const out = {
    network: network.name,
    chainId: Number((await ethers.provider.getNetwork()).chainId),
    deployer: deployer.address,
    deployedAt: new Date().toISOString(),
    contracts: {
      EventTicket: { address: ticketAddr, abi: (await hre.artifacts.readArtifact("EventTicket")).abi },
      TicketMarketplace: { address: marketAddr, abi: (await hre.artifacts.readArtifact("TicketMarketplace")).abi },
    },
  };
  const dir = path.join(__dirname, "..", "deployments");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${network.name}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`Da ghi ${path.relative(process.cwd(), file)}`);

  // Cap nhat cau hinh frontend (theo chainId). Bo qua mang "hardhat" in-process vi no bien mat sau khi chay.
  if (network.name !== "hardhat") {
    const feFile = path.join(__dirname, "..", "frontend", "src", "contracts", "deployments.json");
    fs.mkdirSync(path.dirname(feFile), { recursive: true });
    const all = fs.existsSync(feFile) ? JSON.parse(fs.readFileSync(feFile, "utf8") || "{}") : {};
    all[out.chainId] = { network: out.network, deployedAt: out.deployedAt, ...out.contracts };
    fs.writeFileSync(feFile, JSON.stringify(all, null, 2));
    console.log(`Da cap nhat ${path.relative(process.cwd(), feFile)}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
