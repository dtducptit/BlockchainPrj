const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const PRICE = ethers.parseEther("0.1");
const DAY = 24 * 60 * 60;
const HOUR = 60 * 60;

async function defaultEventParams(overrides = {}) {
  const now = await time.latest();
  return {
    name: "Concert Demo 2027",
    metadataURI: "ipfs://QmDemoMetadata",
    startTime: now + 30 * DAY,
    transferLockPeriod: 24 * HOUR,
    price: PRICE,
    maxSupply: 100,
    maxPerWallet: 4,
    resaleCapBps: 11_000, // 110%
    royaltyBps: 500, // 5%
    ...overrides,
  };
}

/** Triển khai EventTicket + Marketplace, tạo 1 sự kiện, gán checker. */
async function deployFixture() {
  const [admin, organizer, alice, bob, carol, checker, attacker] = await ethers.getSigners();

  const EventTicket = await ethers.getContractFactory("EventTicket");
  const ticket = await EventTicket.deploy(admin.address);

  const Marketplace = await ethers.getContractFactory("TicketMarketplace");
  const market = await Marketplace.deploy(await ticket.getAddress());

  await ticket.setMarketplace(await market.getAddress());
  await ticket.grantRole(await ticket.ORGANIZER_ROLE(), organizer.address);

  const params = await defaultEventParams();
  await ticket.connect(organizer).createEvent(params);
  const eventId = 1n;
  await ticket.connect(organizer).setChecker(eventId, checker.address, true);

  return { ticket, market, params, eventId, admin, organizer, alice, bob, carol, checker, attacker };
}

/** Như trên và Alice đã mua 2 vé (tokenId 1, 2). */
async function withTicketsFixture() {
  const ctx = await deployFixture();
  await ctx.ticket.connect(ctx.alice).buyTicket(ctx.eventId, 2, { value: PRICE * 2n });
  return ctx;
}

/** Tạo dữ liệu QR động: chủ vé ký (tokenId, timestamp). */
async function signQR(ticket, holder, tokenId, timestamp) {
  const ts = timestamp ?? (await time.latest());
  const hash = await ticket.checkInMessageHash(tokenId, ts);
  const sig = await holder.signMessage(ethers.getBytes(hash));
  return { ts, sig };
}

module.exports = { PRICE, DAY, HOUR, defaultEventParams, deployFixture, withTicketsFixture, signQR };
