import { useState } from "react";
import { useWeb3 } from "../lib/web3";
import { fmtDate, fmtDay, fmtDuration, fmtEth, fmtTime, isLocked, loadEvents, nowSec, pct, useLoader } from "../lib/data";
import Ticket from "../components/Ticket";
import { Empty, ErrorBox, Loading, NoDeployment } from "../components/Status";

export default function Events() {
  const { contracts, account, refreshKey, deployment } = useWeb3();
  const { data, loading, error } = useLoader(async () => {
    if (!contracts) return null;
    const events = (await loadEvents(contracts.ticket)).filter((e) => !e.removed);
    const held = {};
    if (account) {
      const counts = await Promise.all(events.map((e) => contracts.ticket.heldCount(e.id, account)));
      events.forEach((e, i) => (held[e.id] = Number(counts[i])));
    }
    return { events, held };
  }, [contracts, account, refreshKey]);

  if (!deployment) return <NoDeployment />;

  const events = data?.events || [];
  const sold = events.reduce((s, e) => s + e.sold, 0);
  const supply = events.reduce((s, e) => s + e.maxSupply, 0);

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Sự kiện đang mở bán</h1>
          <p className="lede">
            Mỗi vé là một NFT trên blockchain. Luật chống phe vé của từng sự kiện in ngay trên vé và được hợp đồng
            thông minh thực thi.
          </p>
        </div>
        <div className="figures">
          <div>
            <b>{events.length}</b>
            <span>sự kiện</span>
          </div>
          <div>
            <b>{sold}</b>
            <span>vé đã bán / {supply}</span>
          </div>
        </div>
      </section>

      {loading && !data && <Loading />}
      {error && <ErrorBox error={error} />}
      {data && events.length === 0 && <Empty>Chưa có sự kiện nào. Ban tổ chức có thể tạo ở trang “Ban tổ chức”.</Empty>}

      <div className="tix-list">
        {events.map((e) => (
          <EventTicket key={e.id} ev={e} held={data.held[e.id] ?? 0} account={account} />
        ))}
      </div>
    </>
  );
}

function EventTicket({ ev, held, account }) {
  const { runTx } = useWeb3();
  const [qty, setQty] = useState(1);
  const now = nowSec();

  const remaining = ev.maxSupply - ev.sold;
  const canHold = Math.max(0, ev.maxPerWallet - held);
  const maxQty = Math.min(remaining, canHold);
  const started = now >= ev.startTime;

  let blocker = null;
  if (ev.cancelled) blocker = "Sự kiện đã bị hủy. Người giữ vé nhận hoàn tiền ở trang “Vé của tôi”.";
  else if (started) blocker = "Sự kiện đã diễn ra";
  else if (!ev.active) blocker = "Tạm dừng bán";
  else if (remaining === 0) blocker = "Hết vé";
  else if (account && canHold === 0) blocker = `Bạn đã giữ đủ ${ev.maxPerWallet} vé`;

  const badges = [];
  if (ev.cancelled) badges.push(["bad", "Đã hủy"]);
  else if (!ev.active) badges.push(["warn", "Tạm dừng bán"]);
  if (remaining === 0) badges.push(["bad", "Hết vé"]);
  if (isLocked(ev, now) && !started && !ev.cancelled) badges.push(["warn", "Đang khóa chuyển nhượng"]);
  if (held > 0) badges.push([ev.cancelled ? "warn" : "ok", `Bạn đang giữ ${held} vé`]);

  const q = Math.min(Math.max(1, qty), Math.max(1, maxQty));
  const buy = () =>
    runTx(`Mua ${q} vé`, (c) => c.ticket.buyTicket(ev.id, q, { value: ev.price * BigInt(q) }));

  return (
    <Ticket
      kicker={`Sự kiện #${ev.id} · ${fmtDate(ev.startTime)}`}
      title={ev.name}
      badges={badges}
      muted={ev.cancelled || started || !ev.active || remaining === 0}
      facts={[
        ["Tối đa mỗi ví", `${ev.maxPerWallet} vé`],
        ["Giá bán lại tối đa", pct(ev.resaleCapBps)],
        ["Royalty cho BTC", pct(ev.royaltyBps)],
        ["Khóa chuyển nhượng", `${fmtDuration(ev.transferLockPeriod)} trước giờ diễn`],
      ]}
      stub={
        <>
          <div className="stub-date">
            <b>{fmtDay(ev.startTime)}</b>
            <span>{fmtTime(ev.startTime)}</span>
          </div>
          <div className="stub-price">
            <b>{fmtEth(ev.price)}</b>
            <span>ETH / vé</span>
          </div>
          <div className="stub-meter" title={`${ev.sold}/${ev.maxSupply}`}>
            <div style={{ width: `${(ev.sold / ev.maxSupply) * 100}%` }} />
          </div>
          <span className="stub-note">
            Còn {remaining}/{ev.maxSupply}
          </span>
        </>
      }
    >
      <div className="buy-row">
        {blocker ? (
          <span className="muted">{blocker}</span>
        ) : (
          <>
            <label className="qty" htmlFor={`qty-${ev.id}`}>
              Số lượng
              <input
                id={`qty-${ev.id}`}
                type="number"
                min={1}
                max={Math.max(1, maxQty)}
                value={qty}
                onChange={(e) => setQty(Number(e.target.value))}
              />
            </label>
            <span className="total">= {fmtEth(ev.price * BigInt(q))} ETH</span>
            <button className="btn" onClick={buy} disabled={!account}>
              {account ? "Mua vé" : "Kết nối ví để mua"}
            </button>
          </>
        )}
      </div>
    </Ticket>
  );
}
