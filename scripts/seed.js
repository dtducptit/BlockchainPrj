// Chuan bi tai khoan demo tren mang local: cap quyen ban to chuc va in danh sach vi.
// Khong tao san su kien hay ve nao; ban to chuc tu tao su kien tren giao dien web.
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

async function main() {
  const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  if (!fs.existsSync(file)) throw new Error(`Chua deploy tren ${network.name}. Chay deploy truoc.`);
  const dep = JSON.parse(fs.readFileSync(file, "utf8"));

  const [admin, organizer, alice, bob, checker] = await ethers.getSigners();
  const ticket = await ethers.getContractAt("EventTicket", dep.contracts.EventTicket.address);

  const role = await ticket.ORGANIZER_ROLE();
  if (await ticket.hasRole(role, organizer.address)) {
    console.log("Vi ban to chuc da co quyen tao su kien");
  } else {
    await (await ticket.connect(admin).grantRole(role, organizer.address)).wait();
    console.log("Da cap quyen tao su kien cho vi ban to chuc");
  }

  console.log("\nTai khoan demo (Hardhat mac dinh):");
  console.table({ admin: admin.address, organizer: organizer.address, alice: alice.address, bob: bob.address, checker: checker.address });
  console.log("Quyen soat ve cap theo tung su kien: sau khi tao su kien, dan dia chi vi checker vao trang Ban to chuc.");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
