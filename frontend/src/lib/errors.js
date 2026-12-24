import { formatEther } from "ethers";

/** Thông báo tiếng Việt cho các custom error của hợp đồng. */
const MESSAGES = {
  // EventTicket
  InvalidEventParams: "Tham số sự kiện không hợp lệ (thời gian phải ở tương lai, giá trần 100–200%, royalty ≤ 20%).",
  EventNotFound: "Sự kiện không tồn tại.",
  NotEventOrganizer: "Bạn không phải ban tổ chức của sự kiện này.",
  EventNotActive: "Sự kiện đang tạm dừng bán vé.",
  SalesClosed: "Đã hết thời gian bán vé.",
  InvalidQuantity: "Số lượng vé không hợp lệ.",
  SoldOut: "Sự kiện đã hết vé.",
  WrongPayment: (a) => `Số tiền không đúng, cần ${formatEther(a[0])}.`,
  ExceedsWalletLimit: "Vượt quá số vé tối đa mỗi ví được giữ cho sự kiện này (C1).",
  TransferOnlyViaMarketplace: "Vé chỉ được chuyển nhượng qua chợ bán lại chính thức (C2).",
  TransferLocked: "Vé đang trong thời gian khóa chuyển nhượng trước sự kiện (C5).",
  TicketAlreadyUsed: "Vé đã được sử dụng (C8).",
  NotChecker: "Ví này không có quyền soát vé cho sự kiện.",
  QRExpired: "Mã QR đã hết hạn, khách cần tạo mã mới (C7).",
  InvalidSignature: "Chữ ký trong QR không phải của chủ vé hiện tại (C7).",
  NothingToWithdraw: "Không có khoản nào để rút.",
  WithdrawFailed: "Rút tiền thất bại.",
  ZeroAddress: "Địa chỉ không hợp lệ.",
  EventIsCancelled: "Sự kiện đã bị hủy: không còn mua, bán lại hay soát vé được. Chủ vé có thể nhận hoàn tiền.",
  EventNotCancelled: "Sự kiện chưa bị hủy nên chưa thể hoàn tiền hoặc xóa.",
  EventAlreadyRemoved: "Sự kiện này đã được xóa khỏi danh sách trước đó.",
  EventAlreadyStarted: "Sự kiện đã bắt đầu, không thể hủy nữa.",
  EventNotStarted: "Doanh thu đang được ký quỹ, chỉ nhận được sau khi sự kiện bắt đầu.",
  RefundFailed: "Chuyển tiền hoàn thất bại.",
  NotTicketOwner: "Bạn không sở hữu vé này (hoặc vé đã được hoàn tiền).",
  // Marketplace
  InvalidPrice: "Giá phải lớn hơn 0.",
  PriceAboveCap: (a) => `Giá vượt giá trần ${formatEther(a[1])} (C3).`,
  NotTransferable: "Vé không thể bán lại: đã dùng hoặc đang trong thời gian khóa.",
  NotListed: "Vé này không còn được rao bán.",
  NotSeller: "Bạn không phải người niêm yết vé này.",
  CannotBuyOwnTicket: "Không thể tự mua vé của chính mình.",
  StaleListing: "Tin rao đã cũ, người bán không còn giữ vé.",
  // OpenZeppelin
  AccessControlUnauthorizedAccount: "Ví không có quyền thực hiện thao tác này.",
  ERC721NonexistentToken: "Vé không tồn tại (C6).",
  ReentrancyGuardReentrantCall: "Phát hiện gọi lại (reentrancy), giao dịch bị chặn.",
};

function findRevertData(e, depth = 0) {
  if (!e || depth > 6) return null;
  if (typeof e === "string") return /^0x[0-9a-f]{8}/i.test(e) ? e : null;
  if (typeof e.data === "string" && /^0x[0-9a-f]{8}/i.test(e.data)) return e.data;
  return (
    findRevertData(e.data, depth + 1) ||
    findRevertData(e.error, depth + 1) ||
    findRevertData(e.info?.error, depth + 1) ||
    findRevertData(e.cause, depth + 1)
  );
}

export function decodeError(err, interfaces = []) {
  if (!err) return "Lỗi không xác định.";
  const rpcCode = [err.code, err.error?.code, err.info?.error?.code, err.data?.originalError?.code].find(
    (c) => typeof c === "number"
  );
  if (err.code === "ACTION_REJECTED" || rpcCode === 4001) {
    return "Bạn đã từ chối trong ví.";
  }
  if (rpcCode === -32002) {
    return "MetaMask đang có một yêu cầu chờ xác nhận. Bấm vào biểu tượng MetaMask trên thanh tiện ích để mở khóa và xác nhận.";
  }
  if (rpcCode === 4100) return "Ví đang khóa hoặc chưa cho phép trang này. Mở MetaMask, đăng nhập rồi thử lại.";

  let name = err.revert?.name;
  let args = err.revert?.args;
  if (!name) {
    const data = findRevertData(err);
    if (data) {
      for (const iface of interfaces) {
        try {
          const parsed = iface.parseError(data);
          if (parsed) {
            name = parsed.name;
            args = parsed.args;
            break;
          }
        } catch {
          /* thử interface tiếp theo */
        }
      }
    }
  }

  if (name) {
    const m = MESSAGES[name];
    if (typeof m === "function") return m(args || []);
    return m || `Hợp đồng từ chối: ${name}`;
  }
  if (err.code === "INSUFFICIENT_FUNDS") return "Ví không đủ số dư.";
  const raw = [err.message, err.shortMessage, err.error?.message, err.info?.error?.message, err.data?.message]
    .filter(Boolean)
    .join(" ");
  if (/nonce too (high|low)|invalid nonce|nonce has already been used/i.test(raw)) {
    return "Nonce của MetaMask lệch với blockchain (thường do vừa khởi động lại node Hardhat). Vào MetaMask → Cài đặt → Nâng cao → \"Xóa dữ liệu thẻ hoạt động\", rồi thử lại.";
  }
  if (err.code === "NETWORK_ERROR" || /ECONNREFUSED|failed to fetch/i.test(err.message || "")) {
    return "Không kết nối được blockchain. Node local đã chạy chưa?";
  }
  return err.shortMessage || err.reason || err.message || String(err);
}
