const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { PRICE, HOUR, deployFixture, withTicketsFixture, signQR } = require("./fixtures");

/**
 * Các kịch bản tấn công / phe vé tương ứng với cơ chế C1..C8 trong thiết kế.
 * Kết quả của file này dùng cho Chương 5 (Thực nghiệm) của báo cáo.
 */
describe("Chống phe vé - kịch bản tấn công", function () {
  describe("C1 - Giới hạn vé mỗi ví", function () {
    it("không mua vượt maxPerWallet trong một giao dịch", async function () {
      const { ticket, attacker, eventId } = await loadFixture(deployFixture);
      await expect(
        ticket.connect(attacker).buyTicket(eventId, 5, { value: PRICE * 5n })
      ).to.be.revertedWithCustomError(ticket, "ExceedsWalletLimit");
    });

    it("không gom vé qua nhiều giao dịch", async function () {
      const { ticket, attacker, eventId } = await loadFixture(deployFixture);
      await ticket.connect(attacker).buyTicket(eventId, 4, { value: PRICE * 4n });
      await expect(
        ticket.connect(attacker).buyTicket(eventId, 1, { value: PRICE })
      ).to.be.revertedWithCustomError(ticket, "ExceedsWalletLimit");
    });

    it("không gom vé qua chợ bán lại", async function () {
      const { ticket, market, alice, attacker, eventId } = await loadFixture(withTicketsFixture);
      await ticket.connect(attacker).buyTicket(eventId, 4, { value: PRICE * 4n });
      await market.connect(alice).list(1, PRICE);
      await expect(market.connect(attacker).buy(1, { value: PRICE })).to.be.revertedWithCustomError(
        ticket,
        "ExceedsWalletLimit"
      );
    });

    it("giới hạn tính riêng cho từng sự kiện", async function () {
      const { ticket, organizer, attacker, eventId, params } = await loadFixture(deployFixture);
      await ticket.connect(organizer).createEvent({ ...params, name: "Event 2" });
      await ticket.connect(attacker).buyTicket(eventId, 4, { value: PRICE * 4n });
      await expect(ticket.connect(attacker).buyTicket(2, 4, { value: PRICE * 4n })).to.not.be.reverted;
    });
  });

  describe("C2 - Chỉ chuyển nhượng qua marketplace", function () {
    it("transferFrom trực tiếp bị chặn", async function () {
      const { ticket, alice, bob } = await loadFixture(withTicketsFixture);
      await expect(ticket.connect(alice).transferFrom(alice.address, bob.address, 1)).to.be.revertedWithCustomError(
        ticket,
        "TransferOnlyViaMarketplace"
      );
    });

    it("safeTransferFrom trực tiếp bị chặn", async function () {
      const { ticket, alice, bob } = await loadFixture(withTicketsFixture);
      await expect(
        ticket.connect(alice)["safeTransferFrom(address,address,uint256)"](alice.address, bob.address, 1)
      ).to.be.revertedWithCustomError(ticket, "TransferOnlyViaMarketplace");
    });

    it("approve cho bên thứ ba rồi chuyển cũng bị chặn (chợ đen)", async function () {
      const { ticket, alice, bob, attacker } = await loadFixture(withTicketsFixture);
      await ticket.connect(alice).approve(attacker.address, 1);
      await expect(ticket.connect(attacker).transferFrom(alice.address, bob.address, 1)).to.be.revertedWithCustomError(
        ticket,
        "TransferOnlyViaMarketplace"
      );
    });
  });

  describe("C3 - Giá trần bán lại", function () {
    it("giá trần = 110% giá gốc", async function () {
      const { ticket } = await loadFixture(withTicketsFixture);
      expect(await ticket.maxResalePrice(1)).to.equal((PRICE * 11_000n) / 10_000n);
    });

    it("niêm yết đúng giá trần được chấp nhận", async function () {
      const { ticket, market, alice } = await loadFixture(withTicketsFixture);
      const cap = await ticket.maxResalePrice(1);
      await expect(market.connect(alice).list(1, cap)).to.not.be.reverted;
    });

    it("niêm yết vượt giá trần 1 wei bị từ chối", async function () {
      const { ticket, market, alice } = await loadFixture(withTicketsFixture);
      const cap = await ticket.maxResalePrice(1);
      await expect(market.connect(alice).list(1, cap + 1n))
        .to.be.revertedWithCustomError(market, "PriceAboveCap")
        .withArgs(cap + 1n, cap);
    });

    it("phe vé bán gấp 3 lần bị từ chối", async function () {
      const { market, alice } = await loadFixture(withTicketsFixture);
      await expect(market.connect(alice).list(1, PRICE * 3n)).to.be.revertedWithCustomError(market, "PriceAboveCap");
    });
  });

  describe("C4 - Royalty cho ban tổ chức", function () {
    it("ban tổ chức nhận 5% mỗi lần bán lại", async function () {
      const { market, organizer, alice, bob, carol } = await loadFixture(withTicketsFixture);
      await market.connect(alice).list(1, PRICE);
      await market.connect(bob).buy(1, { value: PRICE });
      await market.connect(bob).list(1, PRICE);
      await market.connect(carol).buy(1, { value: PRICE });
      expect(await market.pendingWithdrawals(organizer.address)).to.equal((PRICE * 500n * 2n) / 10_000n);
    });
  });

  describe("C5 - Khóa chuyển nhượng trước sự kiện", function () {
    it("không niêm yết được trong 24h trước sự kiện", async function () {
      const { ticket, market, alice, params } = await loadFixture(withTicketsFixture);
      await time.increaseTo(params.startTime - 12 * HOUR);
      expect(await ticket.isTransferable(1)).to.be.false;
      await expect(market.connect(alice).list(1, PRICE)).to.be.revertedWithCustomError(market, "NotTransferable");
    });

    it("niêm yết từ trước nhưng mua trong thời gian khóa bị chặn", async function () {
      const { ticket, market, alice, bob, params } = await loadFixture(withTicketsFixture);
      await market.connect(alice).list(1, PRICE);
      await time.increaseTo(params.startTime - 1 * HOUR);
      await expect(market.connect(bob).buy(1, { value: PRICE })).to.be.revertedWithCustomError(
        ticket,
        "TransferLocked"
      );
    });

    it("trước thời gian khóa vẫn giao dịch bình thường", async function () {
      const { ticket, market, alice, bob, params } = await loadFixture(withTicketsFixture);
      await time.increaseTo(params.startTime - 25 * HOUR);
      await market.connect(alice).list(1, PRICE);
      await market.connect(bob).buy(1, { value: PRICE });
      expect(await ticket.ownerOf(1)).to.equal(bob.address);
    });
  });

  describe("C6 - Chống vé giả", function () {
    it("vé không tồn tại không thể kiểm tra / soát", async function () {
      const { ticket, checker, alice } = await loadFixture(withTicketsFixture);
      const { ts, sig } = await signQR(ticket, alice, 999);
      await expect(ticket.connect(checker).checkIn(999, ts, sig)).to.be.revertedWithCustomError(
        ticket,
        "ERC721NonexistentToken"
      );
    });
  });

  describe("C7 - QR động có chữ ký", function () {
    it("soát vé hợp lệ", async function () {
      const { ticket, alice, checker, eventId } = await loadFixture(withTicketsFixture);
      const { ts, sig } = await signQR(ticket, alice, 1);
      await expect(ticket.connect(checker).checkIn(1, ts, sig))
        .to.emit(ticket, "TicketUsed")
        .withArgs(1, eventId, alice.address, checker.address);
      expect((await ticket.tickets(1)).used).to.be.true;
    });

    it("QR chụp màn hình (quá hạn) bị từ chối", async function () {
      const { ticket, alice, checker } = await loadFixture(withTicketsFixture);
      const { ts, sig } = await signQR(ticket, alice, 1);
      await time.increase(121);
      await expect(ticket.connect(checker).checkIn(1, ts, sig)).to.be.revertedWithCustomError(ticket, "QRExpired");
    });

    it("QR có timestamp ở tương lai xa bị từ chối", async function () {
      const { ticket, alice, checker } = await loadFixture(withTicketsFixture);
      const future = (await time.latest()) + 3600;
      const { ts, sig } = await signQR(ticket, alice, 1, future);
      await expect(ticket.connect(checker).checkIn(1, ts, sig)).to.be.revertedWithCustomError(ticket, "QRExpired");
    });

    it("QR do người không phải chủ vé ký bị từ chối", async function () {
      const { ticket, attacker, checker } = await loadFixture(withTicketsFixture);
      const { ts, sig } = await signQR(ticket, attacker, 1);
      await expect(ticket.connect(checker).checkIn(1, ts, sig)).to.be.revertedWithCustomError(
        ticket,
        "InvalidSignature"
      );
    });

    it("QR của người bán cũ không dùng được sau khi vé đã bán lại", async function () {
      const { ticket, market, alice, bob, checker } = await loadFixture(withTicketsFixture);
      const { ts, sig } = await signQR(ticket, alice, 1); // Alice chụp QR trước khi bán
      await market.connect(alice).list(1, PRICE);
      await market.connect(bob).buy(1, { value: PRICE });
      await expect(ticket.connect(checker).checkIn(1, ts, sig)).to.be.revertedWithCustomError(
        ticket,
        "InvalidSignature"
      );
    });

    it("chữ ký của vé khác không dùng lại được cho vé này", async function () {
      const { ticket, alice, checker } = await loadFixture(withTicketsFixture);
      const { ts, sig } = await signQR(ticket, alice, 2);
      await expect(ticket.connect(checker).checkIn(1, ts, sig)).to.be.revertedWithCustomError(
        ticket,
        "InvalidSignature"
      );
    });

    it("chữ ký sai định dạng bị từ chối", async function () {
      const { ticket, checker } = await loadFixture(withTicketsFixture);
      const ts = await time.latest();
      await expect(ticket.connect(checker).checkIn(1, ts, "0x1234")).to.be.revertedWithCustomError(
        ticket,
        "InvalidSignature"
      );
    });

    it("người không phải checker không soát được vé", async function () {
      const { ticket, alice, attacker } = await loadFixture(withTicketsFixture);
      const { ts, sig } = await signQR(ticket, alice, 1);
      await expect(ticket.connect(attacker).checkIn(1, ts, sig)).to.be.revertedWithCustomError(ticket, "NotChecker");
    });

    it("checker bị thu hồi quyền", async function () {
      const { ticket, organizer, alice, checker, eventId } = await loadFixture(withTicketsFixture);
      await ticket.connect(organizer).setChecker(eventId, checker.address, false);
      const { ts, sig } = await signQR(ticket, alice, 1);
      await expect(ticket.connect(checker).checkIn(1, ts, sig)).to.be.revertedWithCustomError(ticket, "NotChecker");
    });
  });

  describe("C8 - Vé đã sử dụng", function () {
    it("không soát vé hai lần", async function () {
      const { ticket, alice, checker } = await loadFixture(withTicketsFixture);
      const { ts, sig } = await signQR(ticket, alice, 1);
      await ticket.connect(checker).checkIn(1, ts, sig);
      await expect(ticket.connect(checker).checkIn(1, ts, sig)).to.be.revertedWithCustomError(
        ticket,
        "TicketAlreadyUsed"
      );
    });

    it("vé đã dùng không bán lại được", async function () {
      const { ticket, market, alice, bob, checker } = await loadFixture(withTicketsFixture);
      await market.connect(alice).list(1, PRICE);
      const { ts, sig } = await signQR(ticket, alice, 1);
      await ticket.connect(checker).checkIn(1, ts, sig);

      expect(await ticket.isTransferable(1)).to.be.false;
      await expect(market.connect(alice).list(2, PRICE)).to.not.be.reverted; // vé 2 vẫn bình thường
      await expect(market.connect(bob).buy(1, { value: PRICE })).to.be.revertedWithCustomError(
        ticket,
        "TicketAlreadyUsed"
      );
    });
  });
});
