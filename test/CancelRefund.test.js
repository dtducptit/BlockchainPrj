const { expect } = require("chai");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");
const { PRICE, DAY, defaultEventParams, withTicketsFixture, signQR } = require("./fixtures");

describe("Hủy sự kiện & hoàn tiền (ký quỹ)", function () {
  describe("Ký quỹ doanh thu", function () {
    it("doanh thu bán vé nằm trong ký quỹ, ban tổ chức không rút được trước giờ diễn", async function () {
      const { ticket, organizer, eventId } = await loadFixture(withTicketsFixture);
      expect(await ticket.eventEscrow(eventId)).to.equal(PRICE * 2n);
      await expect(ticket.connect(organizer).withdraw()).to.be.revertedWithCustomError(ticket, "NothingToWithdraw");
      await expect(ticket.connect(organizer).releaseRevenue(eventId)).to.be.revertedWithCustomError(
        ticket,
        "EventNotStarted"
      );
    });

    it("chỉ ban tổ chức của sự kiện mới giải ngân được", async function () {
      const { ticket, alice, params, eventId } = await loadFixture(withTicketsFixture);
      await time.increaseTo(params.startTime);
      await expect(ticket.connect(alice).releaseRevenue(eventId)).to.be.revertedWithCustomError(
        ticket,
        "NotEventOrganizer"
      );
    });

    it("không giải ngân hai lần", async function () {
      const { ticket, organizer, params, eventId } = await loadFixture(withTicketsFixture);
      await time.increaseTo(params.startTime);
      await ticket.connect(organizer).releaseRevenue(eventId);
      await expect(ticket.connect(organizer).releaseRevenue(eventId)).to.be.revertedWithCustomError(
        ticket,
        "NothingToWithdraw"
      );
    });
  });

  describe("Hủy sự kiện", function () {
    it("ban tổ chức hủy sự kiện trước giờ diễn", async function () {
      const { ticket, organizer, eventId } = await loadFixture(withTicketsFixture);
      await expect(ticket.connect(organizer).cancelEvent(eventId))
        .to.emit(ticket, "EventCancelled")
        .withArgs(eventId, organizer.address, PRICE * 2n);
      const ev = await ticket.getEventInfo(eventId);
      expect(ev.cancelled).to.equal(true);
      expect(ev.active).to.equal(false);
    });

    it("quản trị viên nền tảng cũng hủy được", async function () {
      const { ticket, admin, eventId } = await loadFixture(withTicketsFixture);
      await expect(ticket.connect(admin).cancelEvent(eventId)).to.emit(ticket, "EventCancelled");
    });

    it("người ngoài không hủy được", async function () {
      const { ticket, attacker, eventId } = await loadFixture(withTicketsFixture);
      await expect(ticket.connect(attacker).cancelEvent(eventId)).to.be.revertedWithCustomError(
        ticket,
        "NotEventOrganizer"
      );
    });

    it("không hủy sau khi sự kiện đã bắt đầu, không hủy hai lần, không hủy sự kiện không tồn tại", async function () {
      const { ticket, organizer, params, eventId } = await loadFixture(withTicketsFixture);
      await expect(ticket.connect(organizer).cancelEvent(99)).to.be.revertedWithCustomError(ticket, "EventNotFound");
      await ticket.connect(organizer).cancelEvent(eventId);
      await expect(ticket.connect(organizer).cancelEvent(eventId)).to.be.revertedWithCustomError(
        ticket,
        "EventIsCancelled"
      );

      await ticket.connect(organizer).createEvent(await defaultEventParams({ startTime: params.startTime }));
      await time.increaseTo(params.startTime + 1);
      await expect(ticket.connect(organizer).cancelEvent(2)).to.be.revertedWithCustomError(
        ticket,
        "EventAlreadyStarted"
      );
    });

    it("sau khi hủy: không mua, không mở bán lại, không bán lại, không soát vé, không giải ngân", async function () {
      const { ticket, market, organizer, alice, bob, checker, params, eventId } = await loadFixture(withTicketsFixture);
      await market.connect(alice).list(1, PRICE); // niêm yết từ trước khi hủy
      await ticket.connect(organizer).cancelEvent(eventId);

      await expect(ticket.connect(bob).buyTicket(eventId, 1, { value: PRICE })).to.be.revertedWithCustomError(
        ticket,
        "EventIsCancelled"
      );
      await expect(ticket.connect(organizer).setEventActive(eventId, true)).to.be.revertedWithCustomError(
        ticket,
        "EventIsCancelled"
      );
      expect(await ticket.isTransferable(2)).to.equal(false);
      await expect(market.connect(alice).list(2, PRICE)).to.be.revertedWithCustomError(market, "NotTransferable");
      await expect(market.connect(bob).buy(1, { value: PRICE })).to.be.revertedWithCustomError(
        ticket,
        "EventIsCancelled"
      );

      const { ts, sig } = await signQR(ticket, alice, 1);
      await expect(ticket.connect(checker).checkIn(1, ts, sig)).to.be.revertedWithCustomError(
        ticket,
        "EventIsCancelled"
      );

      await time.increaseTo(params.startTime);
      await expect(ticket.connect(organizer).releaseRevenue(eventId)).to.be.revertedWithCustomError(
        ticket,
        "EventIsCancelled"
      );
    });
  });

  describe("Xóa sự kiện đã hủy", function () {
    it("ban tổ chức xóa sự kiện đã hủy khỏi danh sách", async function () {
      const { ticket, organizer, eventId } = await loadFixture(withTicketsFixture);
      await ticket.connect(organizer).cancelEvent(eventId);
      expect((await ticket.getEventInfo(eventId)).removed).to.equal(false);
      await expect(ticket.connect(organizer).removeEvent(eventId))
        .to.emit(ticket, "EventRemoved")
        .withArgs(eventId, organizer.address);
      expect((await ticket.getEventInfo(eventId)).removed).to.equal(true);
    });

    it("không xóa được sự kiện chưa hủy, sự kiện không tồn tại, và không xóa hai lần", async function () {
      const { ticket, organizer, eventId } = await loadFixture(withTicketsFixture);
      await expect(ticket.connect(organizer).removeEvent(99)).to.be.revertedWithCustomError(ticket, "EventNotFound");
      await expect(ticket.connect(organizer).removeEvent(eventId)).to.be.revertedWithCustomError(
        ticket,
        "EventNotCancelled"
      );
      await ticket.connect(organizer).cancelEvent(eventId);
      await ticket.connect(organizer).removeEvent(eventId);
      await expect(ticket.connect(organizer).removeEvent(eventId)).to.be.revertedWithCustomError(
        ticket,
        "EventAlreadyRemoved"
      );
    });

    it("chỉ ban tổ chức của sự kiện mới xóa được", async function () {
      const { ticket, admin, organizer, attacker, eventId } = await loadFixture(withTicketsFixture);
      await ticket.connect(organizer).cancelEvent(eventId);
      for (const other of [attacker, admin]) {
        await expect(ticket.connect(other).removeEvent(eventId)).to.be.revertedWithCustomError(
          ticket,
          "NotEventOrganizer"
        );
      }
    });

    it("xóa xong chủ vé vẫn nhận đủ tiền hoàn, ký quỹ không đổi khi xóa", async function () {
      const { ticket, organizer, alice, eventId } = await loadFixture(withTicketsFixture);
      await ticket.connect(organizer).cancelEvent(eventId);
      await expect(ticket.connect(organizer).removeEvent(eventId)).to.changeEtherBalance(ticket, 0);
      expect(await ticket.eventEscrow(eventId)).to.equal(PRICE * 2n);
      await expect(ticket.connect(alice).claimRefund([1, 2])).to.changeEtherBalance(alice, PRICE * 2n);
      expect(await ticket.eventEscrow(eventId)).to.equal(0);
    });
  });

  describe("Hoàn tiền", function () {
    it("chủ vé nhận lại giá gốc cho nhiều vé trong một giao dịch, vé bị đốt", async function () {
      const { ticket, organizer, alice, eventId } = await loadFixture(withTicketsFixture);
      await ticket.connect(organizer).cancelEvent(eventId);

      await expect(ticket.connect(alice).claimRefund([1, 2])).to.changeEtherBalances(
        [alice, ticket],
        [PRICE * 2n, -PRICE * 2n]
      );
      expect(await ticket.eventEscrow(eventId)).to.equal(0);
      expect(await ticket.balanceOf(alice.address)).to.equal(0);
      expect(await ticket.heldCount(eventId, alice.address)).to.equal(0);
      await expect(ticket.ownerOf(1)).to.be.revertedWithCustomError(ticket, "ERC721NonexistentToken");
    });

    it("phát sự kiện TicketRefunded cho từng vé", async function () {
      const { ticket, organizer, alice, eventId } = await loadFixture(withTicketsFixture);
      await ticket.connect(organizer).cancelEvent(eventId);
      await expect(ticket.connect(alice).claimRefund([1]))
        .to.emit(ticket, "TicketRefunded")
        .withArgs(1, eventId, alice.address, PRICE);
    });

    it("không hoàn hai lần cùng một vé (kể cả lặp trong một lệnh)", async function () {
      const { ticket, organizer, alice, eventId } = await loadFixture(withTicketsFixture);
      await ticket.connect(organizer).cancelEvent(eventId);
      await expect(ticket.connect(alice).claimRefund([1, 1])).to.be.revertedWithCustomError(ticket, "NotTicketOwner");
      await ticket.connect(alice).claimRefund([1]);
      await expect(ticket.connect(alice).claimRefund([1])).to.be.revertedWithCustomError(ticket, "NotTicketOwner");
    });

    it("không hoàn vé của người khác, không hoàn khi sự kiện chưa hủy, danh sách rỗng", async function () {
      const { ticket, organizer, alice, bob, eventId } = await loadFixture(withTicketsFixture);
      await expect(ticket.connect(alice).claimRefund([1])).to.be.revertedWithCustomError(ticket, "EventNotCancelled");
      await ticket.connect(organizer).cancelEvent(eventId);
      await expect(ticket.connect(bob).claimRefund([1])).to.be.revertedWithCustomError(ticket, "NotTicketOwner");
      await expect(ticket.connect(alice).claimRefund([])).to.be.revertedWithCustomError(ticket, "InvalidQuantity");
    });

    it("người mua lại trên chợ được hoàn giá gốc, người bán cũ không được hoàn", async function () {
      const { ticket, market, organizer, alice, bob, eventId } = await loadFixture(withTicketsFixture);
      const resale = (PRICE * 110n) / 100n;
      await market.connect(alice).list(1, resale);
      await market.connect(bob).buy(1, { value: resale });
      await ticket.connect(organizer).cancelEvent(eventId);

      await expect(ticket.connect(alice).claimRefund([1])).to.be.revertedWithCustomError(ticket, "NotTicketOwner");
      await expect(ticket.connect(bob).claimRefund([1])).to.changeEtherBalance(bob, PRICE);
    });

    it("vẫn hoàn được trong thời gian khóa chuyển nhượng (C5 chỉ chặn chuyển, không chặn hoàn)", async function () {
      const { ticket, organizer, alice, params, eventId } = await loadFixture(withTicketsFixture);
      await time.increaseTo(params.startTime - 60);
      await ticket.connect(organizer).cancelEvent(eventId);
      await expect(ticket.connect(alice).claimRefund([1, 2])).to.changeEtherBalance(alice, PRICE * 2n);
    });

    it("ký quỹ của sự kiện này không bị dùng để hoàn cho sự kiện khác", async function () {
      const { ticket, organizer, alice, bob, eventId } = await loadFixture(withTicketsFixture);
      await ticket.connect(organizer).createEvent(await defaultEventParams({ price: PRICE * 3n }));
      await ticket.connect(bob).buyTicket(2, 1, { value: PRICE * 3n });
      await ticket.connect(organizer).cancelEvent(eventId);

      await ticket.connect(alice).claimRefund([1, 2]);
      expect(await ticket.eventEscrow(eventId)).to.equal(0);
      expect(await ticket.eventEscrow(2)).to.equal(PRICE * 3n);
      await expect(ticket.connect(bob).claimRefund([3])).to.be.revertedWithCustomError(ticket, "EventNotCancelled");
    });

    it("sự kiện bị hủy khi đang tạm dừng bán vẫn hoàn tiền bình thường", async function () {
      const { ticket, organizer, alice, eventId } = await loadFixture(withTicketsFixture);
      await ticket.connect(organizer).setEventActive(eventId, false);
      await time.increase(DAY);
      await ticket.connect(organizer).cancelEvent(eventId);
      await expect(ticket.connect(alice).claimRefund([2])).to.changeEtherBalance(alice, PRICE);
    });
  });
});
