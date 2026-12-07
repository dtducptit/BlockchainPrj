import { CHAINS, useWeb3 } from "../lib/web3";
import { decodeError } from "../lib/errors";

export function Loading({ text = "Đang đọc dữ liệu từ blockchain…" }) {
  return <p className="state">{text}</p>;
}

export function ErrorBox({ error }) {
  return <p className="state state-error">{decodeError(error)}</p>;
}

export function Empty({ children }) {
  return <div className="state state-empty">{children}</div>;
}

export function NeedWallet({ what = "xem nội dung này" }) {
  const { connect, hasWallet } = useWeb3();
  return (
    <div className="state state-empty">
      <p>Kết nối ví để {what}.</p>
      {hasWallet ? (
        <button className="btn" onClick={connect}>
          Kết nối MetaMask
        </button>
      ) : (
        <p className="muted">Trình duyệt chưa có MetaMask.</p>
      )}
    </div>
  );
}

export function NoDeployment() {
  const { chainId, connected, switchChain, supportedChainIds } = useWeb3();
  const name = CHAINS[chainId]?.name || `chain ${chainId}`;
  return (
    <div className="state state-error">
      <p>
        Chưa có hợp đồng nào được triển khai trên <b>{name}</b>.
      </p>
      {supportedChainIds.length === 0 ? (
        <p className="muted">
          Chạy <code>npm run node</code> rồi <code>npm run deploy:local</code> ở thư mục gốc dự án.
        </p>
      ) : (
        connected && (
          <div className="row">
            {supportedChainIds.map((id) => (
              <button key={id} className="btn btn-ghost" onClick={() => switchChain(id)}>
                Chuyển sang {CHAINS[id]?.name || id}
              </button>
            ))}
          </div>
        )
      )}
    </div>
  );
}

export function Toasts() {
  const { toasts, dismissToast } = useWeb3();
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} onClick={() => dismissToast(t.id)}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
