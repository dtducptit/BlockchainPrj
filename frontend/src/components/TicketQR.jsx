import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { useWeb3 } from "../lib/web3";
import { decodeError } from "../lib/errors";
import { QR_VALIDITY, signCheckIn, useNow } from "../lib/data";

/**
 * QR động (C7): chủ vé ký (contract, chainId, tokenId, timestamp) bằng ví.
 * Mã chỉ có hiệu lực QR_VALIDITY giây; ảnh chụp màn hình sẽ nhanh chóng vô dụng.
 */
export default function TicketQR({ tokenId, eventName, onClose }) {
  const { getSigner, deployment, chainId, pushToast } = useWeb3();
  const [payload, setPayload] = useState(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(1000);

  const remaining = payload ? payload.ts + QR_VALIDITY - now : 0;
  const expired = payload && remaining <= 0;
  const text = payload ? JSON.stringify(payload) : "";

  async function generate() {
    setBusy(true);
    try {
      const signer = await getSigner();
      setPayload(await signCheckIn(signer, deployment.EventTicket.address, chainId, tokenId));
    } catch (e) {
      pushToast("error", decodeError(e));
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    await navigator.clipboard.writeText(text);
    pushToast("success", "Đã sao chép mã QR. Dán vào trang Soát vé để thử.");
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Mã QR vào cổng">
        <div className="modal-head">
          <div>
            <span className="tix-kicker">Vé #{tokenId}</span>
            <h3>{eventName}</h3>
          </div>
          <button className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Đóng">
            Đóng
          </button>
        </div>

        <div className={`qr-box${expired ? " qr-expired" : ""}`}>
          {payload ? (
            <QRCodeSVG value={text} size={240} level="M" marginSize={2} />
          ) : (
            <p className="muted">Mã QR được ký bằng ví của bạn ngay khi tạo và hết hạn sau {QR_VALIDITY} giây.</p>
          )}
        </div>

        {payload && (
          <div className="qr-meter" aria-label="Thời gian hiệu lực">
            <div style={{ width: `${Math.max(0, (remaining / QR_VALIDITY) * 100)}%` }} />
          </div>
        )}
        <p className="qr-status">
          {!payload && "Chưa tạo mã"}
          {payload && !expired && (
            <>
              Còn hiệu lực <b>{remaining}s</b>
            </>
          )}
          {expired && <b className="text-bad">Mã đã hết hạn</b>}
        </p>

        <div className="row">
          <button className="btn" onClick={generate} disabled={busy}>
            {busy ? "Đang chờ ký…" : payload ? "Tạo mã mới" : "Ký và tạo mã QR"}
          </button>
          {payload && !expired && (
            <button className="btn btn-ghost" onClick={copy}>
              Sao chép mã
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
