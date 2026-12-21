const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { PRICE, DAY, defaultEventParams, deployFixture, withTicketsFixture } = require("./fixtures");

describe("EventTicket - chức năng cơ bản", function () {
  describe("Triển khai & phân quyền", function () {
    it("gán đúng admin, marketplace và hỗ trợ các interface", async function () {
      const { ticket, market, admin } = await loadFixture(deployFixture);
      expect(await ticket.hasRole(await ticket.DEFAULT_ADMIN_ROLE(), admin.address)).to.be.true;
      expect(await ticket.marketplace()).to.equal(await market.getAddress());
      expect(await ticket.supportsInterface("0x80ac58cd")).to.be.true; // ERC-721
      expect(await ticket.supportsInterface("0x2a55205a")).to.be.true; // ERC-2981
    });

    it("chỉ admin mới đặt được marketplace", async function () {
      const { ticket, alice } = await loadFixture(deployFixture);
      await expect(ticket.connect(alice).setMarketplace(alice.address)).to.be.revertedWithCustomError(
        ticket,
        "AccessControlUnauthorizedAccount"
      );
    });
  });

  describe("Tạo sự kiện", function () {
    it("ban tổ chức tạo sự kiện thành công", async function () {
      const { ticket, organizer, params } = await loadFixture(deployFixture);
      const e = await ticket.getEventInfo(1);
      expect(e.name).to.equal(params.name);
      expect(e.organizer).to.equal(organizer.address);
      expect(e.price).to.equal(PRICE);
      expect(e.active).to.be.true;
      expect(await ticket.eventCount()).to.equal(1);
    });

    it("người không có ORGANIZER_ROLE không tạo được sự kiện", async function () {
      const { ticket, alice } = await loadFixture(deployFixture);
      await expect(ticket.connect(alice).createEvent(await defaultEventParams())).to.be.revertedWithCustomError(
        ticket,
        "AccessControlUnauthorizedAccount"
      );
    });

    const invalidCases = [
      ["tên rỗng", { name: "" }],
      ["maxSupply = 0", { maxSupply: 0 }],
      ["maxPerWallet = 0", { maxPerWallet: 0 }],
      ["giá trần < 100%", { resaleCapBps: 9_000 }],
      ["giá trần > 200%", { resaleCapBps: 25_000 }],
      ["royalty > 20%", { royaltyBps: 3_000 }],
    ];
    for (const [label, override] of invalidCases) {
      it(`từ chối tham số không hợp lệ: ${label}`, async function () {
        const { ticket, organizer } = await loadFixture(deployFixture);
        await expect(
          ticket.connect(organizer).createEvent(await defaultEventParams(override))
        ).to.be.revertedWithCustomError(ticket, "InvalidEventParams");
      });
    }

    it("từ chối thời điểm bắt đầu trong quá khứ", async function () {
      const { ticket, organizer } = await loadFixture(deployFixture);
      const now = await time.latest();
      await expect(
        ticket.connect(organizer).createEvent(await defaultEventParams({ startTime: now - 1 }))
      ).to.be.revertedWithCustomError(ticket, "InvalidEventParams");
    });
  });

  describe("Mua vé sơ cấp", function () {
    it("mua vé thành công, mint NFT và ghi nhận doanh thu", async function () {
      const { ticket, organizer, alice, eventId } = await loadFixture(deployFixture);
      await expect(ticket.connect(alice).buyTicket(eventId, 2, { value: PRICE * 2n }))
        .to.emit(ticket, "TicketPurchased")
        .withArgs(eventId, alice.address, 1, 2, PRICE * 2n);

      expect(await ticket.ownerOf(1)).to.equal(alice.address);
      expect(await ticket.ownerOf(2)).to.equal(alice.address);
      expect(await ticket.balanceOf(alice.address)).to.equal(2);
      expect(await ticket.heldCount(eventId, alice.address)).to.equal(2);
      expect((await ticket.getEventInfo(eventId)).sold).to.equal(2);
      // Doanh thu vào ký quỹ của sự kiện, chưa giao ngay cho ban tổ chức
      expect(await ticket.eventEscrow(eventId)).to.equal(PRICE * 2n);
      expect(await ticket.pendingWithdrawals(organizer.address)).to.equal(0);
      expect(await ticket.tokenURI(1)).to.equal("ipfs://QmDemoMetadata");
    });

    it("sai số tiền thanh toán", async function () {
      const { ticket, alice, eventId } = await loadFixture(deployFixture);
      await expect(ticket.connect(alice).buyTicket(eventId, 2, { value: PRICE }))
        .to.be.revertedWithCustomError(ticket, "WrongPayment")
        .withArgs(PRICE * 2n, PRICE);
    });

    it("số lượng = 0 hoặc sự kiện không tồn tại", async function () {
      const { ticket, alice, eventId } = await loadFixture(deployFixture);
      await expect(ticket.connect(alice).buyTicket(eventId, 0)).to.be.revertedWithCustomError(ticket, "InvalidQuantity");
      await expect(ticket.connect(alice).buyTicket(99, 1, { value: PRICE })).to.be.revertedWithCustomError(
        ticket,
        "EventNotFound"
      );
    });

    it("hết vé", async function () {
      const { ticket, organizer, alice, bob } = await loadFixture(deployFixture);
      await ticket.connect(organizer).createEvent(await defaultEventParams({ maxSupply: 3 }));
      await ticket.connect(alice).buyTicket(2, 3, { value: PRICE * 3n });
      await expect(ticket.connect(bob).buyTicket(2, 1, { value: PRICE })).to.be.revertedWithCustomError(
        ticket,
        "SoldOut"
      );
    });

    it("sự kiện bị tạm dừng bán", async function () {
      const { ticket, organizer, alice, eventId } = await loadFixture(deployFixture);
      await ticket.connect(organizer).setEventActive(eventId, false);
      await expect(ticket.connect(alice).buyTicket(eventId, 1, { value: PRICE })).to.be.revertedWithCustomError(
        ticket,
        "EventNotActive"
      );
    });

    it("không bán sau khi sự kiện bắt đầu", async function () {
      const { ticket, alice, eventId, params } = await loadFixture(deployFixture);
      await time.increaseTo(params.startTime);
      await expect(ticket.connect(alice).buyTicket(eventId, 1, { value: PRICE })).to.be.revertedWithCustomError(
        ticket,
        "SalesClosed"
      );
    });

    it("chỉ ban tổ chức của sự kiện mới quản lý được sự kiện", async function () {
      const { ticket, alice, eventId } = await loadFixture(deployFixture);
      await expect(ticket.connect(alice).setEventActive(eventId, false)).to.be.revertedWithCustomError(
        ticket,
        "NotEventOrganizer"
      );
      await expect(ticket.connect(alice).setChecker(eventId, alice.address, true)).to.be.revertedWithCustomError(
        ticket,
        "NotEventOrganizer"
      );
    });
  });

  describe("Rút tiền", function () {
    it("ban tổ chức rút doanh thu sau khi sự kiện bắt đầu", async function () {
      const { ticket, organizer, params, eventId } = await loadFixture(withTicketsFixture);
      await time.increaseTo(params.startTime);
      await expect(ticket.connect(organizer).releaseRevenue(eventId))
        .to.emit(ticket, "RevenueReleased")
        .withArgs(eventId, organizer.address, PRICE * 2n);
      expect(await ticket.eventEscrow(eventId)).to.equal(0);
      await expect(ticket.connect(organizer).withdraw()).to.changeEtherBalances(
        [organizer, ticket],
        [PRICE * 2n, -PRICE * 2n]
      );
      expect(await ticket.pendingWithdrawals(organizer.address)).to.equal(0);
    });

    it("không có gì để rút", async function () {
      const { ticket, alice } = await loadFixture(deployFixture);
      await expect(ticket.connect(alice).withdraw()).to.be.revertedWithCustomError(ticket, "NothingToWithdraw");
    });
  });

  describe("ERC-2981 royalty", function () {
    it("trả royalty 5% cho ban tổ chức", async function () {
      const { ticket, organizer } = await loadFixture(withTicketsFixture);
      const [receiver, amount] = await ticket.royaltyInfo(1, ethers.parseEther("1"));
      expect(receiver).to.equal(organizer.address);
      expect(amount).to.equal(ethers.parseEther("0.05"));
    });
  });
});
