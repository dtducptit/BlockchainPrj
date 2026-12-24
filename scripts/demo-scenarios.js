// Chay tu dong cac kich ban demo tren mang local (C1-C8, ky quy, huy su kien & hoan tien).
// Mac dinh chay trong snapshot va khoi phuc lai sau khi xong, de khong lam ban du lieu demo.
// Giu lai trang thai: DEMO_KEEP=1 (vd. npx cross-env DEMO_KEEP=1 hardhat run scripts/demo-scenarios.js --network localhost)
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

const results = [];
let ticket, market;

function decodeRevert(e) {
  if (e?.revert?.name) return e.revert.name;
  const candidates = [e?.data, e?.error?.data, e?.info?.error?.data, e?.error?.error?.data];
  for (const d of candidates) {
    const data = typeof d === "string" ? d : d?.data;
    if (typeof data !== "string" || data.length < 10) continue;
    for (const iface of [ticket.interface, market.interface]) {
      try {
        const parsed = iface.parseError(data);
        if (parsed) return parsed.name;
      } catch {
        /* thu interface khac */
      }
    }
  }
  return e?.shortMessage || e?.message || String(e);
}

function record(group, name, ok, detail) {
  results.push({ group, name, ok, detail });
  console.log(`${ok ? "  PASS" : "  FAIL"}  [${group}] ${name}${detail ? ` -> ${detail}` : ""}`);
}

async function expectOk(group, name, fn) {
  try {
    const tx = await fn();
    const r = tx?.wait ? await tx.wait() : null;
    record(group, name, true, r ? `gas ${r.gasUsed}` : "");
    return r;
  } catch (e) {
    record(group, name, false, `bi tu choi: ${decodeRevert(e)}`);
    return null;
  }
}

async function expectRevert(group, name, errorName, fn) {
  try {
    const tx = await fn();
    if (tx?.wait) await tx.wait();
    record(group, name, false, `KHONG bi chan (mong doi ${errorName})`);
  } catch (e) {
    const got = decodeRevert(e);
    record(group, name, got === errorName, `chan boi ${got}`);
  }
}

function check(group, name, cond, detail) {
  record(group, name, !!cond, detail);
}

async function signQR(holder, tokenId, ts) {
  const hash = await ticket.checkInMessageHash(tokenId, ts);
  return holder.signMessage(ethers.getBytes(hash));
}

async function latest() {
  return (await ethers.provider.getBlock("latest")).timestamp;
}

async function main() {
  const file = path.join(__dirname, "..", "deployments", `${network.name}.json`);
  if (!fs.existsSync(file)) throw new Error(`Chua deploy tren ${network.name}. Chay deploy truoc.`);
  const dep = JSON.parse(fs.readFileSync(file, "utf8")).contracts;
  ticket = await ethers.getContractAt("EventTicket", dep.EventTicket.address);
  market = await ethers.getContractAt("TicketMarketplace", dep.TicketMarketplace.address);

  const keep = process.env.DEMO_KEEP === "1";
  const snapshot = keep ? null : await ethers.provider.send("evm_snapshot", []);

  const [admin, organizer, , , checker, carol, dave, eve] = await ethers.getSigners();
  const ORG = await ticket.ORGANIZER_ROLE();
  if (!(await ticket.hasRole(ORG, organizer.address))) await (await ticket.grantRole(ORG, organizer.address)).wait();

  const DAY = 86400;
  const PRICE = ethers.parseEther("0.1");
  const now = await latest();
  const base = {
    metadataURI: "ipfs://QmScenario",
    transferLockPeriod: DAY,
    price: PRICE,
    maxSupply: 50,
    maxPerWallet: 4,
    resaleCapBps: 11000,
    royaltyBps: 500,
  };

  // Su kien A: kich ban chong phe ve. Su kien B: kich ban huy & hoan tien.
  await (await ticket.connect(organizer).createEvent({ ...base, name: "Kich ban A", startTime: now + 10 * DAY })).wait();
  const A = await ticket.eventCount();
  await (await ticket.connect(organizer).createEvent({ ...base, name: "Kich ban B", startTime: now + 20 * DAY })).wait();
  const B = await ticket.eventCount();
  await (await ticket.connect(organizer).setChecker(A, checker.address, true)).wait();
  await (await ticket.connect(organizer).setChecker(B, checker.address, true)).wait();
  console.log(`\nMang ${network.name} · su kien A = #${A}, B = #${B} · ${keep ? "GIU trang thai" : "chay trong snapshot"}\n`);

  // ---------------- C1 ----------------
  const firstA = (await ticket.totalMinted()) + 1n;
  await expectOk("C1", "Carol mua 4 ve (dung gioi han)", () => ticket.connect(carol).buyTicket(A, 4, { value: PRICE * 4n }));
  await expectRevert("C1", "Carol mua them ve thu 5", "ExceedsWalletLimit", () =>
    ticket.connect(carol).buyTicket(A, 1, { value: PRICE })
  );
  await expectRevert("C1", "Mua 5 ve trong mot giao dich", "ExceedsWalletLimit", () =>
    ticket.connect(dave).buyTicket(A, 5, { value: PRICE * 5n })
  );
  await expectRevert("Mua ve", "Tra sai so tien", "WrongPayment", () =>
    ticket.connect(dave).buyTicket(A, 1, { value: PRICE - 1n })
  );

  // ---------------- C2 ----------------
  const t1 = firstA,
    t2 = firstA + 1n,
    t3 = firstA + 2n;
  await expectRevert("C2", "Carol chuyen ve truc tiep cho Dave", "TransferOnlyViaMarketplace", () =>
    ticket.connect(carol).transferFrom(carol.address, dave.address, t1)
  );
  await (await ticket.connect(carol).approve(eve.address, t1)).wait();
  await expectRevert("C2", "Approve cho ben thu ba roi chuyen (cho den)", "TransferOnlyViaMarketplace", () =>
    ticket.connect(eve).transferFrom(carol.address, eve.address, t1)
  );

  // ---------------- C3 ----------------
  const cap = await ticket.maxResalePrice(t1);
  await expectRevert("C3", `Niem yet vuot gia tran 1 wei (tran ${ethers.formatEther(cap)} ETH)`, "PriceAboveCap", () =>
    market.connect(carol).list(t1, cap + 1n)
  );
  await expectRevert("C3", "Phe ve niem yet gap 3 lan", "PriceAboveCap", () => market.connect(carol).list(t1, PRICE * 3n));
  await expectOk("C3", "Niem yet dung gia tran", () => market.connect(carol).list(t1, cap));

  // ---------------- C4 ----------------
  const royBefore = await market.pendingWithdrawals(organizer.address);
  const sellerBefore = await market.pendingWithdrawals(carol.address);
  await expectRevert("Cho", "Nguoi ban tu mua ve cua minh", "CannotBuyOwnTicket", () =>
    market.connect(carol).buy(t1, { value: cap })
  );
  await expectOk("C4", "Dave mua lai ve tren cho", () => market.connect(dave).buy(t1, { value: cap }));
  const royalty = (await market.pendingWithdrawals(organizer.address)) - royBefore;
  const sellerGot = (await market.pendingWithdrawals(carol.address)) - sellerBefore;
  check("C4", "BTC nhan dung 5% royalty", royalty === (cap * 500n) / 10000n, `${ethers.formatEther(royalty)} ETH`);
  check("C4", "Nguoi ban nhan phan con lai", sellerGot === cap - royalty, `${ethers.formatEther(sellerGot)} ETH`);
  check("C6", "Chu ve moi xac minh duoc on-chain", (await ticket.ownerOf(t1)) === dave.address, "ownerOf = Dave");
  await expectRevert("C6", "Ve khong ton tai (ve gia)", "ERC721NonexistentToken", () => ticket.ownerOf(999999));

  // ---------------- C7, C8 ----------------
  let ts = await latest();
  await expectRevert("C7", "QR do nguoi khac (Carol) ky cho ve cua Dave", "InvalidSignature", async () =>
    ticket.connect(checker).checkIn(t1, ts, await signQR(carol, t1, ts))
  );
  await expectRevert("C7", "QR chup man hinh da qua 2 phut", "QRExpired", async () =>
    ticket.connect(checker).checkIn(t1, ts - 200, await signQR(dave, t1, ts - 200))
  );
  await expectRevert("C7", "Nguoi khong phai nhan vien soat ve", "NotChecker", async () =>
    ticket.connect(eve).checkIn(t1, ts, await signQR(dave, t1, ts))
  );
  ts = await latest();
  const sigOk = await signQR(dave, t1, ts);
  await expectOk("C7", "Soat ve hop le cho Dave", () => ticket.connect(checker).checkIn(t1, ts, sigOk));
  await expectRevert("C8", "Dung lai cung ma QR lan hai", "TicketAlreadyUsed", () =>
    ticket.connect(checker).checkIn(t1, ts, sigOk)
  );
  await expectRevert("C8", "Ban lai ve da su dung", "NotTransferable", () => market.connect(dave).list(t1, PRICE));

  // ---------------- Ky quy ----------------
  check("Ky quy", "Doanh thu su kien A nam trong ky quy", (await ticket.eventEscrow(A)) === PRICE * 4n,
    `${ethers.formatEther(await ticket.eventEscrow(A))} ETH`);
  await expectRevert("Ky quy", "BTC giai ngan truoc gio dien", "EventNotStarted", () =>
    ticket.connect(organizer).releaseRevenue(A)
  );

  // ---------------- Huy su kien & hoan tien ----------------
  const firstB = (await ticket.totalMinted()) + 1n;
  await (await ticket.connect(carol).buyTicket(B, 2, { value: PRICE * 2n })).wait();
  await (await ticket.connect(dave).buyTicket(B, 1, { value: PRICE })).wait();
  const [b1, b2, b3] = [firstB, firstB + 1n, firstB + 2n];
  await (await market.connect(dave).list(b3, PRICE)).wait();
  await expectRevert("Huy", "Nguoi ngoai huy su kien", "NotEventOrganizer", () => ticket.connect(eve).cancelEvent(B));
  await expectOk("Huy", "BTC huy su kien B (3 ve da ban)", () => ticket.connect(organizer).cancelEvent(B));
  await expectRevert("Huy", "Huy lan hai", "EventIsCancelled", () => ticket.connect(organizer).cancelEvent(B));
  await expectRevert("Huy", "Mua ve su kien da huy", "EventIsCancelled", () =>
    ticket.connect(eve).buyTicket(B, 1, { value: PRICE })
  );
  await expectRevert("Huy", "Mo ban lai su kien da huy", "EventIsCancelled", () =>
    ticket.connect(organizer).setEventActive(B, true)
  );
  await expectRevert("Huy", "Mua tin rao cu cua su kien da huy", "EventIsCancelled", () =>
    market.connect(eve).buy(b3, { value: PRICE })
  );
  ts = await latest();
  await expectRevert("Huy", "Soat ve su kien da huy", "EventIsCancelled", async () =>
    ticket.connect(checker).checkIn(b1, ts, await signQR(carol, b1, ts))
  );
  // Xoa truoc khi hoan tien: cac kich ban hoan tien ben duoi chung minh quyen hoan tien khong bi mat.
  await expectRevert("Xoa", "Xoa su kien chua huy (A)", "EventNotCancelled", () => ticket.connect(organizer).removeEvent(A));
  await expectRevert("Xoa", "Nguoi ngoai xoa su kien da huy", "NotEventOrganizer", () => ticket.connect(eve).removeEvent(B));
  await expectOk("Xoa", "BTC xoa su kien B da huy (3 ve chua hoan)", () => ticket.connect(organizer).removeEvent(B));
  await expectRevert("Xoa", "Xoa lan hai", "EventAlreadyRemoved", () => ticket.connect(organizer).removeEvent(B));
  await expectRevert("Hoan tien", "Dave doi hoan ve cua Carol", "NotTicketOwner", () => ticket.connect(dave).claimRefund([b1]));
  await expectRevert("Hoan tien", "Hoan ve cua su kien chua huy (A)", "EventNotCancelled", () =>
    ticket.connect(carol).claimRefund([t2])
  );
  const carolBal = await ethers.provider.getBalance(carol.address);
  const r = await expectOk("Hoan tien", "Carol hoan 2 ve trong mot giao dich", () => ticket.connect(carol).claimRefund([b1, b2]));
  if (r) {
    const received = (await ethers.provider.getBalance(carol.address)) - carolBal + r.gasUsed * r.gasPrice;
    check("Hoan tien", "Carol nhan dung 2 x gia goc", received === PRICE * 2n, `${ethers.formatEther(received)} ETH`);
  }
  await expectRevert("Hoan tien", "Carol hoan lai lan hai", "NotTicketOwner", () => ticket.connect(carol).claimRefund([b1]));
  await expectOk("Hoan tien", "Dave hoan ve dang rao ban", () => ticket.connect(dave).claimRefund([b3]));
  check("Hoan tien", "Ky quy su kien B ve 0", (await ticket.eventEscrow(B)) === 0n, "0 ETH");
  check("Hoan tien", "Ky quy su kien A khong bi dung", (await ticket.eventEscrow(A)) === PRICE * 4n,
    `${ethers.formatEther(await ticket.eventEscrow(A))} ETH`);

  // ---------------- C5 + giai ngan (tua thoi gian) ----------------
  if (keep) {
    console.log("\n(Bo qua kich ban tua thoi gian khi DEMO_KEEP=1 de khong lam cac su kien demo bat dau.)");
  } else {
    const evA = await ticket.getEventInfo(A);
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(evA.startTime) - 3600]);
    await ethers.provider.send("evm_mine", []);
    await expectRevert("C5", "Niem yet trong 24h truoc gio dien", "NotTransferable", () => market.connect(carol).list(t2, PRICE));
    await ethers.provider.send("evm_setNextBlockTimestamp", [Number(evA.startTime) + 60]);
    await ethers.provider.send("evm_mine", []);
    await expectRevert("Mua ve", "Mua ve sau gio dien", "SalesClosed", () => ticket.connect(eve).buyTicket(A, 1, { value: PRICE }));
    await expectRevert("Huy", "Huy su kien da dien ra", "EventAlreadyStarted", () => ticket.connect(organizer).cancelEvent(A));
    await expectOk("Ky quy", "BTC giai ngan doanh thu sau gio dien", () => ticket.connect(organizer).releaseRevenue(A));
    await expectOk("Ky quy", "BTC rut doanh thu ve vi", () => ticket.connect(organizer).withdraw());
    await expectOk("C4", "BTC rut royalty", () => market.connect(organizer).withdraw());
  }

  // ---------------- Tong ket ----------------
  const pass = results.filter((x) => x.ok).length;
  console.log(`\nKet qua: ${pass}/${results.length} kich ban dung nhu mong doi`);
  const fails = results.filter((x) => !x.ok);
  if (fails.length) {
    console.log("Kich ban sai:");
    fails.forEach((f) => console.log(`  - [${f.group}] ${f.name}: ${f.detail}`));
    process.exitCode = 1;
  }

  if (snapshot) {
    await ethers.provider.send("evm_revert", [snapshot]);
    console.log("Da khoi phuc trang thai blockchain truoc khi chay kich ban.");
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
