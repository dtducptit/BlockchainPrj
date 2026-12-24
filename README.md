# Hệ thống vé sự kiện NFT chống phe vé

Phát hành và chuyển nhượng vé sự kiện dưới dạng NFT (ERC-721), dùng smart contract để hạn chế đầu cơ vé.

## Cơ chế chống phe vé

| # | Cơ chế | Vị trí cài đặt |
|---|---|---|
| C1 | Giới hạn số vé mỗi ví nắm giữ cùng lúc (theo từng sự kiện) | `EventTicket._update` |
| C2 | Chỉ chuyển nhượng qua marketplace chính thức | `EventTicket._update` |
| C3 | Giá trần bán lại (vd. 110% giá gốc) | `EventTicket.maxResalePrice`, `TicketMarketplace.list` |
| C4 | Royalty cho ban tổ chức (ERC-2981) | `EventTicket.royaltyInfo`, `TicketMarketplace.buy` |
| C5 | Khóa chuyển nhượng N giờ trước sự kiện | `EventTicket._update`, `isTransferable` |
| C6 | Quyền sở hữu xác minh on-chain (chống vé giả) | ERC-721 `ownerOf` |
| C7 | QR động có chữ ký chủ vé, hết hạn sau 120s | `EventTicket.checkIn` |
| C8 | Vé đã soát không dùng lại / không chuyển được | `EventTicket.checkIn`, `_update` |

**Bảo vệ người mua khi sự kiện bị hủy:** tiền bán vé được ký quỹ theo từng sự kiện (`eventEscrow`) đến giờ diễn. Ban tổ chức hoặc quản trị viên có thể hủy sự kiện trước giờ diễn (`cancelEvent`). Từ lúc đó sự kiện không bán, không chuyển nhượng và không soát vé được nữa. Người đang giữ vé tự gọi `claimRefund` để nhận lại giá gốc, vé bị đốt. Ban tổ chức có thể xóa sự kiện đã hủy khỏi danh sách (`removeEvent`) để trang chính gọn lại, người giữ vé vẫn nhận hoàn tiền được sau khi xóa. Nếu sự kiện diễn ra bình thường, ban tổ chức gọi `releaseRevenue` sau giờ diễn để nhận doanh thu.

## Cấu trúc

```
contracts/
  EventTicket.sol         ERC721 + ERC2981 + AccessControl: sự kiện, mua vé, soát vé, ký quỹ, hủy & hoàn tiền
  TicketMarketplace.sol   Chợ bán lại: niêm yết, hủy, mua, rút tiền
test/
  fixtures.js             Dữ liệu dùng chung cho test
  EventTicket.test.js     Chức năng cơ bản
  Marketplace.test.js     Bán lại vé
  AntiScalping.test.js    Kịch bản tấn công C1–C8
  CancelRefund.test.js    Hủy, xóa sự kiện, ký quỹ và hoàn tiền
scripts/
  deploy.js               Deploy 2 contract, ghi deployments/<network>.json (địa chỉ + ABI)
  seed.js                 Chuẩn bị tài khoản demo trên mạng local: cấp quyền ban tổ chức, in địa chỉ các ví (không tạo sẵn sự kiện)
  demo-scenarios.js       Chạy tự động 48 kịch bản demo trên node local (npm run demo:local), tự khôi phục trạng thái
frontend/
  src/lib/web3.jsx        Kết nối ví, chọn mạng, gửi giao dịch, thông báo
  src/lib/errors.js       Dịch custom error của hợp đồng sang tiếng Việt
  src/lib/data.js         Đọc dữ liệu on-chain, luật nghiệp vụ, ký QR động
  src/components/         Ticket (hình vé), TicketQR, Scanner, Header, Status
  src/pages/              Events, MyTickets, Market, Organizer, CheckIn
```

## Cách chạy

Yêu cầu: Node.js LTS.

```bash
npm install
npm test               # chạy toàn bộ test
npm run test:gas       # test kèm bảng chi phí gas
npm run coverage       # độ phủ code

# Mạng local (mở 2 terminal)
npm run node           # terminal 1: chạy blockchain local
npm run deploy:local   # terminal 2: deploy
npm run seed:local     # cấp quyền ban tổ chức và in tài khoản demo (không tạo sự kiện)
npm run demo:local     # (tùy chọn) chạy 48 kịch bản kiểm thử, tự khôi phục trạng thái sau khi chạy
```

Node local lưu dữ liệu trong bộ nhớ: mỗi lần tắt `npm run node` phải chạy lại `deploy:local` và `seed:local`.

### Chạy giao diện web (React + Vite + ethers.js)

```bash
npm --prefix frontend install   # lần đầu
npm run frontend                # http://localhost:5173
```

`deploy.js` tự ghi địa chỉ và ABI vào `frontend/src/contracts/deployments.json` (theo chainId), nên chỉ cần deploy lại là frontend nhận hợp đồng mới. Khi chưa kết nối ví, trang vẫn đọc được dữ liệu qua `http://127.0.0.1:8545`.

**Cài MetaMask cho demo local:**
1. Thêm mạng: RPC `http://127.0.0.1:8545`, Chain ID `31337`, ký hiệu `ETH`. Nút “Chuyển sang Hardhat Local” trong app cũng tự thêm được mạng này.
2. Import các tài khoản test mà `npm run node` in ra (khóa công khai, **chỉ dùng cho local**). Theo thứ tự trong `seed.js`: #0 admin, #1 ban tổ chức, #2 Alice, #3 Bob, #4 nhân viên soát vé.
3. Mỗi lần khởi động lại node: vào MetaMask → Settings → Advanced → **Clear activity tab data**, để tránh lỗi sai nonce.

**Các trang:**

| Trang | Vai trò | Chức năng |
|---|---|---|
| Sự kiện | Khách | Xem sự kiện cùng luật chống phe vé, mua vé (C1), thấy trạng thái tạm dừng / đã hủy |
| Vé của tôi | Khách | Xem vé, tạo QR động có chữ ký (C7), bán lại với giá trần (C3), hủy niêm yết, rút tiền, nhận hoàn tiền vé của sự kiện đã hủy |
| Chợ bán lại | Khách | Mua vé bán lại, hiển thị mức chênh so với giá gốc và royalty (C4); tin rao của sự kiện đã hủy bị ẩn |
| Ban tổ chức | BTC / Admin | BTC: tạo sự kiện, tạm dừng bán, hủy sự kiện của mình, xóa sự kiện đã hủy khỏi danh sách, cấp quyền soát vé, nhận doanh thu ký quỹ sau giờ diễn, rút doanh thu và royalty. Admin: cấp ORGANIZER_ROLE |
| Soát vé | Nhân viên | Quét QR bằng camera hoặc dán mã, kiểm tra 7 điều kiện off-chain (đúng hợp đồng và mạng, vé tồn tại, quyền soát vé, sự kiện chưa hủy, vé chưa dùng, chữ ký của chủ vé, mã còn hạn), rồi gọi `checkIn` on-chain |

> Hợp đồng cho phép quản trị viên hủy sự kiện của ban tổ chức khác và cho phép thu hồi quyền soát vé (`setChecker(..., false)`), nhưng giao diện web chưa có nút cho hai thao tác này.

**Kịch bản demo đề xuất** (sau `deploy:local` và `seed:local`, bắt đầu khi chưa có sự kiện nào):
1. Ví BTC: ở trang Ban tổ chức, nhập tên → Tạo sự kiện (các luật đã điền sẵn: giá 0,05 ETH, 4 vé/ví, giá trần 110%, royalty 5%). Ở bảng “Sự kiện của bạn”, dán địa chỉ ví nhân viên soát vé → Cấp.
2. Ví Alice: mua 4 vé. Nút mua biến mất, hiện “Bạn đã giữ đủ 4 vé” (C1).
3. Ví Alice: ở “Vé của tôi”, bán lại vé #1 với giá 0,06 ETH, giao diện cảnh báo và hợp đồng từ chối. Bấm Giá trần (0,055 ETH) → Niêm yết thì được (C3).
4. Ví Bob: mua vé #1 ở Chợ bán lại, sau đó ví BTC thấy royalty tăng (C4).
5. Ví Bob: ở “Vé của tôi”, bấm Hiện QR → Ký và tạo mã QR → Sao chép mã.
6. Ví nhân viên soát vé: dán mã → Kiểm tra mã → Xác nhận cho vào. Kiểm tra lại cùng mã thì bị báo vé đã dùng (C8). Đợi quá 2 phút thì mã hết hạn (C7).
7. Ví BTC: Hủy sự kiện → Xác nhận hủy, rồi Xóa sự kiện → Xác nhận xóa. Sự kiện biến mất khỏi trang Sự kiện.
8. Ví Alice: ở “Vé của tôi” vẫn nhận được hoàn tiền 3 vé còn lại (0,15 ETH), dù sự kiện đã bị xóa khỏi danh sách.

Deploy lên testnet: sao chép `.env.example` thành `.env`, điền khóa của **ví test** cùng RPC URL, rồi chạy `npm run deploy:sepolia` hoặc `npm run deploy:amoy`.

## Kết quả thực nghiệm (Solidity 0.8.24, optimizer 200 runs)

- **Unit test:** 76/76 pass (`npm test`)
- **Kịch bản demo end-to-end:** 48/48 đúng như mong đợi (`npm run demo:local`)
- **Coverage:** 99.2% statements, 90% branches, 100% functions, 99.34% lines. Các nhánh chưa có test chủ yếu là nhánh phòng vệ: địa chỉ 0 (`ZeroAddress`), chuyển ETH thất bại (`WithdrawFailed`, `RefundFailed`), tin rao cũ (`StaleListing`) và gọi lại (reentrancy).

| Thao tác | Gas | Điều kiện đo |
|---|---|---|
| Deploy `EventTicket` | 3 385 097 | |
| Deploy `TicketMarketplace` | 691 054 | |
| `createEvent` | 150 290 → 167 510 | cao nhất: sự kiện đầu tiên của hợp đồng |
| `buyTicket` (1 vé → 4 vé) | 157 331 → 320 957 | 4 vé là giới hạn mỗi ví (C1) trong bộ test |
| `list` (niêm yết) | 87 550 | |
| `buy` (mua lại) | 130 954 → 157 654 | cao nhất: lần bán lại đầu tiên |
| `cancel` (hủy niêm yết) | 26 640 | |
| `checkIn` (soát vé) | 61 482 | trung bình |
| `withdraw` (EventTicket / Marketplace) | 32 397 / 32 308 | |
| `cancelEvent` (hủy sự kiện) | 34 721 → 37 029 | ban tổ chức hủy → quản trị viên hủy |
| `removeEvent` (xóa sự kiện đã hủy) | 30 903 | |
| `claimRefund` (1 vé → 2 vé) | 55 534 → 69 105 | thấp nhất: hoàn vé duy nhất đang giữ |
| `releaseRevenue` (giải ngân ký quỹ) | 51 007 | |

Gas của `buyTicket` theo số vé, đo trong cùng điều kiện (lần bán đầu tiên của hợp đồng):

| Số vé | 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| Gas | 174 431 | 223 273 | 272 115 | 320 957 |

Mỗi vé thêm trong cùng giao dịch tốn 48 842 gas. Với một ví mới, ở sự kiện đã có người mua, mua gộp 4 vé tốn 286 757 gas, so với 458 324 gas nếu mua 4 lần riêng (tiết kiệm khoảng 37%).

## Quyết định thiết kế đáng chú ý

- **Không escrow khi niêm yết:** vé vẫn ở ví người bán, nên hủy niêm yết không cần chuyển vé (tránh kẹt vé trong thời gian khóa C5).
- **Marketplace là operator mặc định** (`isApprovedForAll`): người bán không cần `approve`. Đổi lại, hệ thống phải tin tưởng hợp đồng marketplace và quản trị viên, vì quản trị viên có thể đổi địa chỉ marketplace bất cứ lúc nào (`setMarketplace`).
- **Pull payment** (`pendingWithdrawals` + `withdraw`) kết hợp `ReentrancyGuard` và mẫu Checks-Effects-Interactions để chống reentrancy.
- **Ký quỹ doanh thu theo sự kiện:** ban tổ chức chỉ nhận tiền sau giờ diễn, nên khi hủy thì hợp đồng luôn đủ tiền hoàn (trước khi hoàn, `escrow = price × sold`, và mỗi vé chỉ được hoàn một lần). Ký quỹ tách riêng từng sự kiện, nên hủy sự kiện này không đụng đến tiền của sự kiện khác.
- **Hoàn tiền dạng pull theo lô:** chủ vé tự gọi `claimRefund([...])` cho nhiều vé trong một giao dịch, hợp đồng không phải lặp qua mọi người mua (tránh giới hạn gas). Vé bị đốt trước khi chuyển tiền (CEI + `nonReentrant`), nên không hoàn được hai lần.
- **Xóa sự kiện chỉ là đánh dấu:** `removeEvent` bật cờ `removed`, giao diện dựa vào đó để ẩn sự kiện. Dữ liệu vé và ký quỹ giữ nguyên, nên BTC không thể dùng việc xóa để né hoàn tiền. Chỉ xóa được sự kiện đã hủy, và lịch sử vẫn tra được trên blockchain.
- **Hoàn theo giá gốc, trả cho chủ vé hiện tại:** người mua lại trên chợ nhận giá gốc. Phần chênh tối đa theo giá trần C3 đã thuộc về người bán, còn royalty C4 đã thuộc về BTC. Nhờ C3, khoản thiệt tối đa của người mua lại bị chặn ở mức (giá trần − giá gốc).
- **Soát vé xác minh chữ ký on-chain:** nhân viên soát vé không thể tự đánh dấu vé của người khác nếu không có QR do chủ vé ký.
- **QR tạo theo yêu cầu:** mỗi mã cần một lần ký trên MetaMask, thay vì tự làm mới mỗi 30 giây, vì mỗi lần ký đều bật cửa sổ xác nhận của ví.

## Hạn chế / hướng phát triển

- Tấn công Sybil (một người dùng nhiều ví) vượt qua được C1. Hướng khắc phục: voucher mint ký bởi backend sau KYC, hoặc định danh phi tập trung.
- Giá trần C3 chỉ kiểm soát số tiền trả qua hợp đồng. Hai bên vẫn có thể thỏa thuận trả thêm tiền bên ngoài.
- Ban tổ chức nhận doanh thu ngay khi sự kiện bắt đầu, nên nếu sự kiện thực tế không diễn ra mà BTC không gọi `cancelEvent` thì người mua không được bảo vệ. Hướng khắc phục: thời gian tranh chấp sau sự kiện, oracle hoặc bỏ phiếu của người giữ vé trước khi giải ngân.
- Hoàn tiền không bao gồm royalty và phần chênh giá của người mua lại trên chợ.
- QR chưa tự làm mới được. Hướng khắc phục: session key hoặc ví nhúng.
- Trải nghiệm ví: có thể dùng Account Abstraction (ERC-4337) và paymaster để miễn phí gas cho người dùng. Khi đó `checkIn` cần hỗ trợ thêm ERC-1271, vì hiện chỉ xác minh chữ ký ECDSA của ví thường (EOA).
