import { useWeb3 } from "../lib/web3";
import {
  fmtDate,
  fmtDay,
  fmtEth,
  fmtTime,
  isLocked,
  loadEvents,
  loadTickets,
  royaltyOf,
  sameAddr,
  short,
  useLoader,
} from "../lib/data";
import Ticket from "../components/Ticket";
import { Empty, ErrorBox, Loading, NoDeployment } from "../components/Status";

export default function Market() {
  const { contracts, account, refreshKey, deployment, runTx } = useWeb3();

  const { data, loading, error } = useLoader(async () => {
    if (!contracts) return null;
    const [events, tickets] = await Promise.all([loadEvents(contracts.ticket), loadTickets(contracts.ticket, contracts.market)]);
    const byId = Object.fromEntries(events.map((e) => [e.id, e]));
    let held = {};
    if (account) {
      const counts = await Promise.all(events.map((e) => contracts.ticket.heldCount(e.id, account)));
      events.forEach((e, i) => (held[e.id] = Number(counts[i])));
    }
    const listings = tickets
      .filter((t) => t.listing)
      .map((t) => ({ ...t, ev: byId[t.eventId] }))
      .filter((t) => !t.ev.cancelled)
      .sort((a, b) => a.ev.startTime - b.ev.startTime || a.id - b.id);
    return { listings, held };
  }, [contracts, account, refreshKey]);

  if (!deployment) return <NoDeployment />;
  const listings = data?.listings || [];
  const atOriginal = listings.filter((l) => l.listing.price <= l.ev.price).length;

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Chợ bán lại chính thức</h1>
          <p className="lede">
            Kênh duy nhất để sang nhượng vé. Giá không được vượt giá trần ban tổ chức đặt, và mỗi giao dịch trích royalty
            cho ban tổ chức.
          </p>
        </div>
        <div className="figures">
          <div>
            <b>{listings.length}</b>
            <span>vé đang rao</span>
          </div>
          <div>
            <b>{atOriginal}</b>
            <span>bằng hoặc dưới giá gốc</span>
          </div>
        </div>
      </section>

      {loading && !data && <Loading />}
      {error && <ErrorBox error={error} />}
      {data && listings.length === 0 && <Empty>Hiện chưa có vé nào được rao bán lại.</Empty>}

      <div className="tix-list">
        {listings.map((t) => {
          const { ev, listing } = t;
          const mine = sameAddr(listing.seller, account);
          const locked = isLocked(ev);
          const full = account && (data.held[ev.id] ?? 0) >= ev.maxPerWallet;
          const markup = Number(((listing.price - ev.price) * 10000n) / ev.price) / 100;

          let blocker = null;
          if (t.used) blocker = "Vé đã sử dụng";
          else if (locked) blocker = "Đang khóa chuyển nhượng";
          else if (mine) blocker = "Vé của bạn";
          else if (full) blocker = `Bạn đã giữ đủ ${ev.maxPerWallet} vé`;

          return (
            <Ticket
              key={t.id}
              kicker={`Vé #${t.id} · ${fmtDate(ev.startTime)}`}
              title={ev.name}
              muted={t.used || locked}
              badges={[
                markup > 0 ? ["warn", `+${markup.toLocaleString("vi-VN")}% so với giá gốc`] : ["ok", "Không cao hơn giá gốc"],
              ]}
              facts={[
                ["Người bán", short(listing.seller)],
                ["Giá gốc", `${fmtEth(ev.price)} ETH`],
                ["BTC nhận", `${fmtEth(royaltyOf(ev, listing.price))} ETH`],
              ]}
              stub={
                <>
                  <div className="stub-date">
                    <b>{fmtDay(ev.startTime)}</b>
                    <span>{fmtTime(ev.startTime)}</span>
                  </div>
                  <div className="stub-price">
                    <b>{fmtEth(listing.price)}</b>
                    <span>ETH</span>
                  </div>
                </>
              }
            >
              <div className="buy-row">
                {blocker ? (
                  <span className="muted">{blocker}</span>
                ) : (
                  <button
                    className="btn"
                    disabled={!account}
                    onClick={() => runTx(`Mua lại vé #${t.id}`, (c) => c.market.buy(t.id, { value: listing.price }))}
                  >
                    {account ? `Mua với ${fmtEth(listing.price)} ETH` : "Kết nối ví để mua"}
                  </button>
                )}
              </div>
            </Ticket>
          );
        })}
      </div>
    </>
  );
}
