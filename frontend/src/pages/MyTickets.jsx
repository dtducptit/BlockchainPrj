import { useState } from "react";
import { formatEther, parseEther } from "ethers";
import { useWeb3 } from "../lib/web3";
import {
  fmtDate,
  fmtDay,
  fmtEth,
  fmtTime,
  isLocked,
  loadEvents,
  loadTickets,
  lockStartsAt,
  resaleCap,
  royaltyOf,
  sameAddr,
  useLoader,
} from "../lib/data";
import Ticket from "../components/Ticket";
import TicketQR from "../components/TicketQR";
import { Empty, ErrorBox, Loading, NeedWallet, NoDeployment } from "../components/Status";

export default function MyTickets() {
  const { contracts, account, refreshKey, deployment, runTx } = useWeb3();
  const [qrFor, setQrFor] = useState(null);

  const { data, loading, error } = useLoader(async () => {
    if (!contracts || !account) return null;
    const [events, tickets, balance] = await Promise.all([
      loadEvents(contracts.ticket),
      loadTickets(contracts.ticket, contracts.market),
      contracts.market.pendingWithdrawals(account),
    ]);
    const byId = Object.fromEntries(events.map((e) => [e.id, e]));
    const mine = tickets.filter((t) => sameAddr(t.owner, account)).map((t) => ({ ...t, ev: byId[t.eventId] }));
    return { mine, balance };
  }, [contracts, account, refreshKey]);

  if (!deployment) return <NoDeployment />;
  if (!account) return <NeedWallet what="xem vé bạn đang sở hữu" />;

  const mine = data?.mine || [];
  const active = mine.filter((t) => !t.used && !t.ev.cancelled).length;
  const refundable = mine.filter((t) => t.ev.cancelled);
  const refundTotal = refundable.reduce((s, t) => s + t.ev.price, 0n);

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Vé của tôi</h1>
          <p className="lede">
            Tạo mã QR khi đến cổng. Mã được ký bằng ví của bạn và hết hạn sau 2 phút, nên ảnh chụp màn hình không dùng
            lại được.
          </p>
        </div>
        <div className="figures">
          <div>
            <b>{active}</b>
            <span>vé chưa dùng</span>
          </div>
          <div>
            <b>{fmtEth(data?.balance ?? 0n)}</b>
            <span>ETH chờ rút</span>
            {data?.balance > 0n && (
              <button
                className="btn btn-sm"
                onClick={() => runTx("Rút tiền bán vé", (c) => c.market.withdraw())}
              >
                Rút về ví
              </button>
            )}
          </div>
        </div>
      </section>

      {refundable.length > 0 && (
        <section className="panel refund-panel">
          <div>
            <h2>Có {refundable.length} vé thuộc sự kiện đã bị hủy</h2>
            <p className="muted">
              Tiền bán vé được hợp đồng giữ ký quỹ nên luôn đủ để hoàn. Bạn nhận lại đúng giá gốc mỗi vé; vé sẽ bị đốt
              sau khi hoàn.
            </p>
          </div>
          <button
            className="btn"
            onClick={() =>
              runTx(`Hoàn tiền ${refundable.length} vé`, (c) => c.ticket.claimRefund(refundable.map((t) => t.id)))
            }
          >
            Nhận {fmtEth(refundTotal)} ETH
          </button>
        </section>
      )}

      {loading && !data && <Loading />}
      {error && <ErrorBox error={error} />}
      {data && mine.length === 0 && <Empty>Ví này chưa có vé nào. Hãy mua ở trang “Sự kiện” hoặc “Chợ bán lại”.</Empty>}

      <div className="tix-list">
        {mine.map((t) => (
          <OwnedTicket key={t.id} t={t} onShowQR={() => setQrFor(t)} />
        ))}
      </div>

      {qrFor && <TicketQR tokenId={qrFor.id} eventName={qrFor.ev.name} onClose={() => setQrFor(null)} />}
    </>
  );
}

function OwnedTicket({ t, onShowQR }) {
  const { runTx } = useWeb3();
  const { ev } = t;
  const cap = resaleCap(ev);
  const locked = isLocked(ev);
  const [price, setPrice] = useState("");
  const [selling, setSelling] = useState(false);

  let priceWei = null;
  try {
    priceWei = price ? parseEther(price) : null;
  } catch {
    priceWei = null;
  }
  const overCap = priceWei != null && priceWei > cap;

  const refund = () => runTx(`Hoàn tiền vé #${t.id}`, (c) => c.ticket.claimRefund([t.id]));

  if (ev.cancelled) {
    return (
      <Ticket
        kicker={`Vé #${t.id} · ${fmtDate(ev.startTime)}`}
        title={ev.name}
        badges={[["bad", "Sự kiện đã hủy"]]}
        muted
        facts={[
          ["Giá gốc", `${fmtEth(ev.price)} ETH`],
          ["Số tiền được hoàn", `${fmtEth(ev.price)} ETH`],
        ]}
        stub={
          <>
            <div className="stub-id">
              <span>Mã vé</span>
              <b>#{t.id}</b>
            </div>
            <button className="btn btn-invert" onClick={refund}>
              Nhận hoàn tiền
            </button>
          </>
        }
      >
        <div className="buy-row">
          <span className="muted">
            Ban tổ chức đã hủy sự kiện. Vé không còn dùng để vào cổng hay bán lại; bạn nhận lại giá gốc từ ký quỹ.
          </span>
        </div>
      </Ticket>
    );
  }

  const badges = [];
  if (t.used) badges.push(["muted", "Đã sử dụng"]);
  else if (t.listing) badges.push(["ok", `Đang rao bán ${fmtEth(t.listing.price)} ETH`]);
  if (!t.used && locked) badges.push(["warn", "Đã khóa chuyển nhượng"]);

  const list = async () => {
    const ok = await runTx(`Niêm yết vé #${t.id}`, (c) => c.market.list(t.id, priceWei));
    if (ok) setSelling(false);
  };

  return (
    <Ticket
      kicker={`Vé #${t.id} · ${fmtDate(ev.startTime)}`}
      title={ev.name}
      badges={badges}
      muted={t.used}
      facts={[
        ["Giá gốc", `${fmtEth(ev.price)} ETH`],
        ["Giá bán lại tối đa", `${fmtEth(cap)} ETH`],
        ["Hạn chót bán lại", fmtDate(lockStartsAt(ev))],
      ]}
      stub={
        <>
          <div className="stub-date">
            <b>{fmtDay(ev.startTime)}</b>
            <span>{fmtTime(ev.startTime)}</span>
          </div>
          <div className="stub-id">
            <span>Mã vé</span>
            <b>#{t.id}</b>
          </div>
          {t.used ? (
            <span className="stub-stamp">Đã vào cổng</span>
          ) : (
            <button className="btn btn-invert" onClick={onShowQR}>
              Hiện QR
            </button>
          )}
        </>
      }
    >
      {!t.used && (
        <div className="buy-row">
          {t.listing ? (
            <button className="btn btn-ghost" onClick={() => runTx(`Hủy niêm yết vé #${t.id}`, (c) => c.market.cancel(t.id))}>
              Hủy niêm yết
            </button>
          ) : locked ? (
            <span className="muted">Đã quá hạn bán lại, vé chỉ còn dùng để vào cổng.</span>
          ) : selling ? (
            <>
              <label className="qty" htmlFor={`price-${t.id}`}>
                Giá bán (ETH)
                <input
                  id={`price-${t.id}`}
                  inputMode="decimal"
                  value={price}
                  placeholder={formatEther(cap)}
                  onChange={(e) => setPrice(e.target.value.replace(",", "."))}
                />
              </label>
              <button className="btn btn-ghost btn-sm" onClick={() => setPrice(formatEther(cap))}>
                Giá trần
              </button>
              <button className="btn" onClick={list} disabled={!priceWei || priceWei === 0n}>
                Niêm yết
              </button>
              <span className={overCap ? "text-bad" : "muted"}>
                {overCap
                  ? "Vượt giá trần, hợp đồng sẽ từ chối (C3)"
                  : priceWei
                    ? `Bạn nhận ${fmtEth(priceWei - royaltyOf(ev, priceWei))} ETH sau royalty`
                    : ""}
              </span>
            </>
          ) : (
            <button className="btn btn-ghost" onClick={() => setSelling(true)}>
              Bán lại vé này
            </button>
          )}
        </div>
      )}
    </Ticket>
  );
}
