import { ZeroAddress, formatEther, getBytes, solidityPackedKeccak256 } from "ethers";
import { useEffect, useState } from "react";

export const QR_VALIDITY = 120;

// ---------------- Định dạng ----------------
export function fmtEth(wei, digits = 4) {
  const n = Number(formatEther(wei ?? 0n));
  return n.toLocaleString("vi-VN", { maximumFractionDigits: digits });
}
export const fmtDate = (ts) =>
  new Date(ts * 1000).toLocaleString("vi-VN", { dateStyle: "medium", timeStyle: "short" });
export const fmtDay = (ts) => new Date(ts * 1000).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" });
export const fmtTime = (ts) => new Date(ts * 1000).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
export const short = (a) => (a ? `${a.slice(0, 6)}…${a.slice(-4)}` : "");
export const sameAddr = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
export const nowSec = () => Math.floor(Date.now() / 1000);
export const pct = (bps) => `${(Number(bps) / 100).toLocaleString("vi-VN")}%`;

export function fmtDuration(sec) {
  if (sec <= 0) return "0 giờ";
  const d = Math.floor(sec / 86400);
  const h = Math.round((sec % 86400) / 3600);
  if (d && h) return `${d} ngày ${h} giờ`;
  if (d) return `${d} ngày`;
  return `${h || 1} giờ`;
}

// ---------------- Nạp dữ liệu từ hợp đồng ----------------
function normalizeEvent(id, e) {
  return {
    id,
    name: e.name,
    metadataURI: e.metadataURI,
    organizer: e.organizer,
    startTime: Number(e.startTime),
    transferLockPeriod: Number(e.transferLockPeriod),
    price: e.price,
    maxSupply: Number(e.maxSupply),
    sold: Number(e.sold),
    maxPerWallet: Number(e.maxPerWallet),
    resaleCapBps: Number(e.resaleCapBps),
    royaltyBps: Number(e.royaltyBps),
    active: e.active,
    cancelled: e.cancelled,
    removed: !!e.removed,
  };
}

export async function loadEvents(ticket) {
  const count = Number(await ticket.eventCount());
  const ids = Array.from({ length: count }, (_, i) => i + 1);
  const raw = await Promise.all(ids.map((id) => ticket.getEventInfo(id)));
  return raw.map((e, i) => normalizeEvent(ids[i], e));
}

/** Toàn bộ vé đang tồn tại kèm chủ sở hữu và tin rao (phù hợp quy mô demo). Vé đã hoàn tiền bị đốt nên bỏ qua. */
export async function loadTickets(ticket, market) {
  const total = Number(await ticket.totalMinted());
  const ids = Array.from({ length: total }, (_, i) => i + 1);
  const all = await Promise.all(
    ids.map(async (id) => {
      const owner = await ticket.ownerOf(id).catch(() => null);
      if (!owner) return null;
      const [t, l] = await Promise.all([ticket.tickets(id), market.listings(id)]);
      return {
        id,
        owner,
        eventId: Number(t.eventId),
        used: t.used,
        listing: l.seller === ZeroAddress ? null : { seller: l.seller, price: l.price },
      };
    })
  );
  return all.filter(Boolean);
}

// ---------------- Luật nghiệp vụ phía client ----------------
export const isLocked = (ev, now = nowSec()) => now + ev.transferLockPeriod >= ev.startTime;
export const lockStartsAt = (ev) => ev.startTime - ev.transferLockPeriod;
export const resaleCap = (ev) => (ev.price * BigInt(ev.resaleCapBps)) / 10000n;
export const royaltyOf = (ev, price) => (price * BigInt(ev.royaltyBps)) / 10000n;

// ---------------- QR động (C7) ----------------
export function checkInHash(contract, chainId, tokenId, ts) {
  return solidityPackedKeccak256(["address", "uint256", "uint256", "uint256"], [contract, chainId, tokenId, ts]);
}

export async function signCheckIn(signer, contract, chainId, tokenId) {
  const ts = nowSec();
  const sig = await signer.signMessage(getBytes(checkInHash(contract, chainId, tokenId, ts)));
  return { t: "etix", c: contract, n: Number(chainId), id: Number(tokenId), ts, s: sig };
}

// ---------------- Hooks ----------------
export function useLoader(fn, deps) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  useEffect(() => {
    let alive = true;
    setState((s) => ({ ...s, loading: true, error: null }));
    Promise.resolve()
      .then(fn)
      .then((data) => alive && setState({ data, loading: false, error: null }))
      .catch((error) => alive && setState({ data: null, loading: false, error }));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(nowSec());
  useEffect(() => {
    const t = setInterval(() => setNow(nowSec()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}
