// Tao du lieu mau tren mang local: 1 ban to chuc, 3 su kien (1 bi huy), vai giao dich mua/ban lai.
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

async function main() {
  const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  if (!fs.existsSync(file)) throw new Error(`Chua deploy tren ${network.name}. Chay deploy truoc.`);
  const dep = JSON.parse(fs.readFileSync(file, "utf8"));

  const [admin, organizer, alice, bob, checker] = await ethers.getSigners();
  const ticket = await ethers.getContractAt("EventTicket", dep.contracts.EventTicket.address);
  const market = await ethers.getContractAt("TicketMarketplace", dep.contracts.TicketMarketplace.address);

  await (await ticket.connect(admin).grantRole(await ticket.ORGANIZER_ROLE(), organizer.address)).wait();

  const now = (await ethers.provider.getBlock("latest")).timestamp;
  const DAY = 86400;
  const events = [
    { name: "Live Concert Ha Noi 2027", metadataURI: "ipfs://QmConcertDemo", startTime: now + 30 * DAY,
      transferLockPeriod: DAY, price: ethers.parseEther("0.05"), maxSupply: 500, maxPerWallet: 4,
      resaleCapBps: 11000, royaltyBps: 500 },
    { name: "Tech Conference HCM 2027", metadataURI: "ipfs://QmConferenceDemo", startTime: now + 60 * DAY,
      transferLockPeriod: 2 * DAY, price: ethers.parseEther("0.02"), maxSupply: 200, maxPerWallet: 2,
      resaleCapBps: 10000, royaltyBps: 300 },
    { name: "Festival Da Nang 2027 (da huy)", metadataURI: "ipfs://QmFestivalDemo", startTime: now + 45 * DAY,
      transferLockPeriod: DAY, price: ethers.parseEther("0.03"), maxSupply: 300, maxPerWallet: 4,
      resaleCapBps: 12000, royaltyBps: 500 },
  ];
  for (const e of events) {
    await (await ticket.connect(organizer).createEvent(e)).wait();
    console.log(`Tao su kien: ${e.name}`);
  }
  const eventId = 1n;
  await (await ticket.connect(organizer).setChecker(eventId, checker.address, true)).wait();

  await (await ticket.connect(alice).buyTicket(eventId, 2, { value: events[0].price * 2n })).wait();
  console.log("Alice mua 2 ve (token 1, 2)");
  const cap = await ticket.maxResalePrice(1);
  await (await market.connect(alice).list(1, cap)).wait();
  console.log(`Alice niem yet ve #1 gia ${ethers.formatEther(cap)} ETH (gia tran)`);
  await (await market.connect(bob).buy(1, { value: cap })).wait();
  console.log("Bob mua lai ve #1");
  await (await market.connect(alice).list(2, events[0].price)).wait();
  console.log("Alice rao ban ve #2 bang gia goc (de cho ban lai co du lieu demo)");

  // Su kien 3: ban ve roi bi huy -> demo hoan tien tu ky quy
  await (await ticket.connect(alice).buyTicket(3, 1, { value: events[2].price })).wait();
  await (await ticket.connect(bob).buyTicket(3, 2, { value: events[2].price * 2n })).wait();
  await (await ticket.connect(organizer).cancelEvent(3)).wait();
  console.log("Su kien #3: Alice mua 1 ve, Bob mua 2 ve, roi ban to chuc HUY -> ca hai nhan hoan tien o trang Ve cua toi");

  console.log("\nTai khoan demo (Hardhat mac dinh):");
  console.table({ admin: admin.address, organizer: organizer.address, alice: alice.address, bob: bob.address, checker: checker.address });
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
