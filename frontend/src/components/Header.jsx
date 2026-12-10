import { NavLink } from "react-router-dom";
import { CHAINS, useWeb3 } from "../lib/web3";
import { short } from "../lib/data";

const LINKS = [
  ["/", "Sự kiện"],
  ["/my-tickets", "Vé của tôi"],
  ["/market", "Chợ bán lại"],
  ["/organizer", "Ban tổ chức"],
  ["/check-in", "Soát vé"],
];

export default function Header() {
  const { account, connected, chainId, deployment, connect, hasWallet } = useWeb3();
  // hasWallet chỉ dùng cho tooltip; nút luôn bấm được để hiện lý do khi không kết nối được.
  const chainName = CHAINS[chainId]?.name || `Chain ${chainId}`;

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <NavLink to="/" className="brand">
          <svg viewBox="0 0 40 24" width="40" height="24" aria-hidden="true">
            <path d="M3 2h34a2 2 0 0 1 2 2v5a3 3 0 0 0 0 6v5a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2v-5a3 3 0 0 0 0-6V4a2 2 0 0 1 2-2z" fill="currentColor" />
            <path d="M27 4v16" stroke="var(--brand-ink)" strokeWidth="1.6" strokeDasharray="2 2" />
          </svg>
          <span>VéChuỗi</span>
        </NavLink>
        <nav className="nav">
          {LINKS.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === "/"}>
              {label}
            </NavLink>
          ))}
        </nav>
        <div className="wallet">
          <span className={`chain ${deployment ? "" : "chain-bad"}`} title="Mạng đang dùng">
            {chainName}
          </span>
          {connected ? (
            <span className="addr" title={account}>
              {short(account)}
            </span>
          ) : (
            <button className="btn btn-sm" onClick={connect} title={hasWallet ? "" : "Chưa phát hiện MetaMask"}>
              Kết nối ví
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
