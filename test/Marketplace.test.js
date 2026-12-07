const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture } = require("@nomicfoundation/hardhat-network-helpers");
const { PRICE, withTicketsFixture } = require("./fixtures");

describe("TicketMarketplace - bán lại vé", function () {
  it("niêm yết vé", async function () {
    const { market, alice } = await loadFixture(withTicketsFixture);
    await expect(market.connect(alice).list(1, PRICE)).to.emit(market, "TicketListed").withArgs(1, alice.address, PRICE);
    const l = await market.listings(1);
    expect(l.seller).to.equal(alice.address);
    expect(l.price).to.equal(PRICE);
  });

  it("không phải chủ vé thì không niêm yết được", async function () {
    const { market, bob } = await loadFixture(withTicketsFixture);
    await expect(market.connect(bob).list(1, PRICE)).to.be.revertedWithCustomError(market, "NotTicketOwner");
  });

  it("giá niêm yết = 0", async function () {
    const { market, alice } = await loadFixture(withTicketsFixture);
    await expect(market.connect(alice).list(1, 0)).to.be.revertedWithCustomError(market, "InvalidPrice");
  });

  it("hủy niêm yết", async function () {
    const { market, alice, bob } = await loadFixture(withTicketsFixture);
    await market.connect(alice).list(1, PRICE);
    await expect(market.connect(bob).cancel(1)).to.be.revertedWithCustomError(market, "NotSeller");
    await expect(market.connect(alice).cancel(1)).to.emit(market, "ListingCancelled").withArgs(1, alice.address);
    await expect(market.connect(bob).buy(1, { value: PRICE })).to.be.revertedWithCustomError(market, "NotListed");
  });

  it("mua lại vé: chuyển NFT và chia tiền đúng", async function () {
    const { ticket, market, organizer, alice, bob, eventId } = await loadFixture(withTicketsFixture);
    const resale = ethers.parseEther("0.11");
    const royalty = (resale * 500n) / 10_000n;
    await market.connect(alice).list(1, resale);

    await expect(market.connect(bob).buy(1, { value: resale }))
      .to.emit(market, "TicketResold")
      .withArgs(1, alice.address, bob.address, resale, royalty);

    expect(await ticket.ownerOf(1)).to.equal(bob.address);
    expect(await ticket.heldCount(eventId, alice.address)).to.equal(1);
    expect(await ticket.heldCount(eventId, bob.address)).to.equal(1);
    expect(await market.pendingWithdrawals(organizer.address)).to.equal(royalty);
    expect(await market.pendingWithdrawals(alice.address)).to.equal(resale - royalty);
    expect((await market.listings(1)).seller).to.equal(ethers.ZeroAddress);
  });

  it("sai số tiền / tự mua vé của mình", async function () {
    const { market, alice, bob } = await loadFixture(withTicketsFixture);
    await market.connect(alice).list(1, PRICE);
    await expect(market.connect(bob).buy(1, { value: PRICE - 1n })).to.be.revertedWithCustomError(market, "WrongPayment");
    await expect(market.connect(alice).buy(1, { value: PRICE })).to.be.revertedWithCustomError(
      market,
      "CannotBuyOwnTicket"
    );
  });

  it("người bán và ban tổ chức rút tiền", async function () {
    const { market, organizer, alice, bob } = await loadFixture(withTicketsFixture);
    await market.connect(alice).list(1, PRICE);
    await market.connect(bob).buy(1, { value: PRICE });
    const royalty = (PRICE * 500n) / 10_000n;

    await expect(market.connect(alice).withdraw()).to.changeEtherBalance(alice, PRICE - royalty);
    await expect(market.connect(organizer).withdraw()).to.changeEtherBalance(organizer, royalty);
    await expect(market.connect(alice).withdraw()).to.be.revertedWithCustomError(market, "NothingToWithdraw");
  });

  it("vé đã bán lại có thể tiếp tục bán lại (giá trần tính theo giá gốc)", async function () {
    const { ticket, market, alice, bob, carol } = await loadFixture(withTicketsFixture);
    const cap = await ticket.maxResalePrice(1);
    await market.connect(alice).list(1, cap);
    await market.connect(bob).buy(1, { value: cap });
    await market.connect(bob).list(1, cap);
    await market.connect(carol).buy(1, { value: cap });
    expect(await ticket.ownerOf(1)).to.equal(carol.address);
  });
});
