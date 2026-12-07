# Hệ thống vé sự kiện NFT chống phe vé

Đồ án thạc sĩ: phát hành và chuyển nhượng vé sự kiện dưới dạng NFT (ERC-721), dùng smart contract để hạn chế đầu cơ vé.

## Cơ chế chống phe vé

| # | Cơ chế | Vị trí cài đặt |
|---|---|---|
| C1 | Giới hạn số vé mỗi ví (theo từng sự kiện) | `EventTicket._update` |
| C2 | Chỉ chuyển nhượng qua marketplace chính thức | `EventTicket._update` |
| C3 | Giá trần bán lại (vd. 110% giá gốc) | `TicketMarketplace.list` |
| C4 | Royalty cho ban tổ chức (ERC-2981) | `EventTicket.royaltyInfo`, `TicketMarketplace.buy` |
| C5 | Khóa chuyển nhượng N giờ trước sự kiện | `EventTicket._update`, `isTransferable` |
| C6 | Quyền sở hữu xác minh on-chain (chống vé giả) | ERC-721 `ownerOf` |
| C7 | QR động có chữ ký chủ vé, hết hạn sau 120s | `EventTicket.checkIn` |
| C8 | Vé đã soát không dùng lại / không chuyển được | `EventTicket.checkIn`, `_update` |

## Cấu trúc

```
contracts/
  EventTicket.sol         ERC721 + ERC2981 + AccessControl: sự kiện, mua vé, soát vé
  TicketMarketplace.sol   Chợ bán lại: niêm yết, hủy, mua, rút tiền
test/
  fixtures.js             Dữ liệu dùng chung cho test
  EventTicket.test.js     Chức năng cơ bản
  Marketplace.test.js     Bán lại vé
  AntiScalping.test.js    Kịch bản tấn công C1–C8
scripts/
  deploy.js               Deploy 2 contract, ghi deployments/<network>.json (địa chỉ + ABI)
  seed.js                 Tạo dữ liệu mẫu trên mạng local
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
npm run seed:local     #             tạo dữ liệu mẫu
```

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
| Sự kiện | Khách | Xem sự kiện cùng luật chống phe vé, mua vé (C1) |
| Vé của tôi | Khách | Xem vé, tạo QR động có chữ ký (C7), bán lại với giá trần (C3), hủy niêm yết, rút tiền |
| Chợ bán lại | Khách | Mua vé bán lại, hiển thị mức chênh so với giá gốc và royalty (C4) |
| Ban tổ chức | BTC / Admin | Tạo sự kiện, tạm dừng bán, cấp quyền soát vé, rút doanh thu và royalty, cấp ORGANIZER_ROLE |
| Soát vé | Nhân viên | Quét QR bằng camera hoặc dán mã, kiểm tra 5 điều kiện off-chain, rồi gọi `checkIn` on-chain |

**Kịch bản demo đề xuất** (sau `deploy:local` và `seed:local`):
1. Ví Alice: mua thêm vé đến khi bị chặn ở mức 4 vé/ví (C1).
2. Ví Alice: bán lại vé với giá cao hơn giá trần, giao diện cảnh báo và hợp đồng từ chối (C3).
3. Ví Bob: mua vé #2 ở Chợ bán lại, sau đó ví BTC thấy royalty tăng (C4).
4. Ví Bob: ở “Vé của tôi”, bấm Hiện QR → Ký → Sao chép mã.
5. Ví nhân viên soát vé: dán mã → Kiểm tra → Xác nhận cho vào. Dán lại cùng mã thì bị báo vé đã dùng (C8). Đợi quá 2 phút thì mã hết hạn (C7).

> QR được tạo khi người dùng yêu cầu và cần một lần ký trên MetaMask, thay vì tự làm mới mỗi 30 giây, vì mỗi lần ký đều bật cửa sổ xác nhận của ví. Có thể dùng session key hoặc ví nhúng để tự làm mới QR. Nên nêu điểm này trong phần hạn chế.

Deploy lên testnet: sao chép `.env.example` thành `.env`, điền khóa của **ví test** cùng RPC URL, rồi chạy `npm run deploy:sepolia` hoặc `npm run deploy:amoy`.

## Kết quả thực nghiệm (Solidity 0.8.24, optimizer 200 runs)

- **Test:** 56/56 pass
- **Coverage:** 98.9% statements, 87% branches, 100% functions, 99.1% lines

| Thao tác | Gas trung bình |
|---|---|
| Deploy `EventTicket` | 2 846 840 |
| Deploy `TicketMarketplace` | 691 066 |
| `createEvent` | 162 401 |
| `buyTicket` (1 vé → 5 vé) | 223 261 → 320 945 |
| `list` (niêm yết) | 87 239 |
| `buy` (mua lại) | 151 506 |
| `cancel` | 26 640 |
| `checkIn` (soát vé) | 59 177 |
| `withdraw` | ~32 300 |

## Quyết định thiết kế đáng chú ý

- **Không escrow khi niêm yết:** vé vẫn ở ví người bán, nên hủy niêm yết không cần chuyển vé (tránh kẹt vé trong thời gian khóa C5).
- **Marketplace là operator mặc định** (`isApprovedForAll`): người bán không cần `approve`. Đổi lại, hệ thống phải tin tưởng hợp đồng marketplace, và đây là giả định tin cậy cần nêu trong báo cáo.
- **Pull payment** (`pendingWithdrawals` + `withdraw`) kết hợp `ReentrancyGuard` và mẫu Checks-Effects-Interactions để chống reentrancy.
- **Soát vé xác minh chữ ký on-chain:** nhân viên soát vé không thể tự đánh dấu vé của người khác nếu không có QR do chủ vé ký.

## Hạn chế / hướng phát triển

- Tấn công Sybil (một người dùng nhiều ví) vượt qua được C1. Hướng khắc phục: voucher mint ký bởi backend sau KYC (C9), hoặc định danh phi tập trung.
- Chưa có cơ chế hủy sự kiện và hoàn tiền.
- Trải nghiệm ví: có thể dùng Account Abstraction (ERC-4337) và paymaster để miễn phí gas cho người dùng.
