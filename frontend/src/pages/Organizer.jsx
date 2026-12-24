import { useState } from "react";
import { isAddress, parseEther } from "ethers";
import { useWeb3 } from "../lib/web3";
import { fmtDate, fmtEth, loadEvents, nowSec, pct, sameAddr, useLoader } from "../lib/data";
import { ErrorBox, Loading, NeedWallet, NoDeployment } from "../components/Status";

const toLocalInput = (d) => {
  const off = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - off).toISOString().slice(0, 16);
};

const DEFAULT_FORM = () => ({
  name: "",
  metadataURI: "ipfs://",
  start: toLocalInput(new Date(Date.now() + 30 * 86400000)),
  lockHours: "24",
  price: "0.05",
  maxSupply: "100",
  maxPerWallet: "4",
  capPercent: "110",
  royaltyPercent: "5",
});

export default function Organizer() {
  const { contracts, account, refreshKey, deployment, runTx } = useWeb3();

  const { data, loading, error } = useLoader(async () => {
    if (!contracts || !account) return null;
    const t = contracts.ticket;
    const [orgRole, adminRole] = await Promise.all([t.ORGANIZER_ROLE(), t.DEFAULT_ADMIN_ROLE()]);
    const [isOrganizer, isAdmin, events, primary, royalty] = await Promise.all([
      t.hasRole(orgRole, account),
      t.hasRole(adminRole, account),
      loadEvents(t),
      t.pendingWithdrawals(account),
      contracts.market.pendingWithdrawals(account),
    ]);
    const own = events.filter((e) => sameAddr(e.organizer, account) && !e.removed);
    const escrows = await Promise.all(own.map((e) => t.eventEscrow(e.id)));
    own.forEach((e, i) => (e.escrow = escrows[i]));
    return { isOrganizer, isAdmin, orgRole, events: own, primary, royalty };
  }, [contracts, account, refreshKey]);

  if (!deployment) return <NoDeployment />;
  if (!account) return <NeedWallet what="quản lý sự kiện" />;
  if (loading && !data) return <Loading />;
  if (error) return <ErrorBox error={error} />;
  if (!data) return null;

  const sold = data.events.reduce((s, e) => s + e.sold, 0);
  const escrowed = data.events.filter((e) => !e.cancelled).reduce((s, e) => s + e.escrow, 0n);

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Ban tổ chức</h1>
          <p className="lede">
            Tạo sự kiện và đặt luật chống phe vé cho từng sự kiện, cấp quyền soát vé, rút doanh thu bán vé và royalty
            bán lại. Tiền bán vé được ký quỹ đến giờ diễn; nếu hủy sự kiện, người giữ vé tự nhận lại giá gốc.
          </p>
        </div>
        <div className="figures">
          <div>
            <b>{fmtEth(data.primary)}</b>
            <span>ETH bán vé chờ rút</span>
            {data.primary > 0n && (
              <button className="btn btn-sm" onClick={() => runTx("Rút doanh thu bán vé", (c) => c.ticket.withdraw())}>
                Rút
              </button>
            )}
          </div>
          <div>
            <b>{fmtEth(escrowed)}</b>
            <span>ETH đang ký quỹ</span>
          </div>
          <div>
            <b>{fmtEth(data.royalty)}</b>
            <span>ETH royalty</span>
            {data.royalty > 0n && (
              <button className="btn btn-sm" onClick={() => runTx("Rút royalty", (c) => c.market.withdraw())}>
                Rút
              </button>
            )}
          </div>
          <div>
            <b>{sold}</b>
            <span>vé đã bán</span>
          </div>
        </div>
      </section>

      {!data.isOrganizer && !data.isAdmin && (
        <p className="state state-error">
          Ví này chưa có quyền ban tổ chức (ORGANIZER_ROLE). Hãy nhờ quản trị viên cấp quyền.
        </p>
      )}

      <div className="org-grid">
        {data.isOrganizer && <CreateEventForm />}
        {data.isAdmin && <GrantRoleForm role={data.orgRole} />}
      </div>

      {data.events.length > 0 && (
        <section className="panel">
          <h2>Sự kiện của bạn</h2>
          <div className="scroll">
            <table className="table stack">
              <thead>
                <tr>
                  <th>Sự kiện</th>
                  <th>Thời gian</th>
                  <th className="num">Đã bán</th>
                  <th className="num">Ký quỹ</th>
                  <th>Luật</th>
                  <th>Trạng thái</th>
                  <th>Nhân viên soát vé</th>
                </tr>
              </thead>
              <tbody>
                {data.events.map((e) => (
                  <EventRow key={e.id} ev={e} />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

function EventRow({ ev }) {
  const { runTx } = useWeb3();
  const [checker, setChecker] = useState("");
  const [confirming, setConfirming] = useState(false);
  const valid = isAddress(checker);
  const started = nowSec() >= ev.startTime;
  const unrefunded = ev.price > 0n ? Number(ev.escrow / ev.price) : 0;
  return (
    <tr>
      <td data-l="Sự kiện">
        <b>
          #{ev.id} {ev.name}
        </b>
      </td>
      <td data-l="Thời gian" className="nowrap">
        {fmtDate(ev.startTime)}
      </td>
      <td data-l="Đã bán" className="num">
        {ev.sold}/{ev.maxSupply}
      </td>
      <td data-l="Ký quỹ" className="num nowrap">
        {fmtEth(ev.escrow)} ETH
        {!ev.cancelled && started && ev.escrow > 0n && (
          <div>
            <button
              className="btn btn-sm"
              onClick={() => runTx(`Nhận doanh thu sự kiện #${ev.id}`, (c) => c.ticket.releaseRevenue(ev.id))}
            >
              Nhận doanh thu
            </button>
          </div>
        )}
        {!ev.cancelled && !started && ev.escrow > 0n && <div className="small muted">mở sau giờ diễn</div>}
      </td>
      <td data-l="Luật" className="small">
        ≤{ev.maxPerWallet} vé/ví · trần {pct(ev.resaleCapBps)} · royalty {pct(ev.royaltyBps)}
      </td>
      <td data-l="Trạng thái">
        {ev.cancelled ? (
          <>
            <span className="badge badge-bad">Đã hủy</span>
            <div className="small muted">
              {unrefunded > 0 ? `${unrefunded} vé chưa nhận hoàn tiền` : "Đã hoàn tiền hết"}
            </div>
            {confirming ? (
              <>
                <div className="row-actions">
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={async () => {
                      await runTx(`Xóa sự kiện #${ev.id}`, (c) => c.ticket.removeEvent(ev.id));
                      setConfirming(false);
                    }}
                  >
                    Xác nhận xóa
                  </button>
                  <button className="btn btn-sm btn-ghost" onClick={() => setConfirming(false)}>
                    Thôi
                  </button>
                </div>
                <div className="small muted">
                  Sự kiện sẽ biến mất khỏi danh sách và không khôi phục được.
                  {unrefunded > 0 && " Người giữ vé vẫn nhận hoàn tiền ở trang “Vé của tôi”."}
                </div>
              </>
            ) : (
              <div className="row-actions">
                <button className="btn btn-sm btn-danger-ghost" onClick={() => setConfirming(true)}>
                  Xóa sự kiện
                </button>
              </div>
            )}
          </>
        ) : started ? (
          <span className="badge badge-muted">Đã diễn ra</span>
        ) : confirming ? (
          <div className="row-actions">
            <button
              className="btn btn-sm btn-danger"
              onClick={async () => {
                await runTx(`Hủy sự kiện #${ev.id}`, (c) => c.ticket.cancelEvent(ev.id));
                setConfirming(false);
              }}
            >
              Xác nhận hủy ({ev.sold} vé sẽ được hoàn)
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => setConfirming(false)}>
              Thôi
            </button>
          </div>
        ) : (
          <div className="row-actions">
            <button
              className={`btn btn-sm ${ev.active ? "btn-ghost" : ""}`}
              onClick={() =>
                runTx(ev.active ? "Tạm dừng bán" : "Mở bán lại", (c) => c.ticket.setEventActive(ev.id, !ev.active))
              }
            >
              {ev.active ? "Đang bán · Dừng" : "Đã dừng · Mở"}
            </button>
            <button className="btn btn-sm btn-danger-ghost" onClick={() => setConfirming(true)}>
              Hủy sự kiện
            </button>
          </div>
        )}
      </td>
      <td data-l="Soát vé">
        {ev.cancelled ? (
          <span className="muted">—</span>
        ) : (
        <div className="inline-form">
          <input
            id={`checker-${ev.id}`}
            placeholder="0x… địa chỉ ví"
            value={checker}
            onChange={(e) => setChecker(e.target.value.trim())}
            aria-label="Địa chỉ ví nhân viên soát vé"
          />
          <button
            className="btn btn-sm"
            disabled={!valid}
            onClick={async () => {
              const ok = await runTx("Cấp quyền soát vé", (c) => c.ticket.setChecker(ev.id, checker, true));
              if (ok) setChecker("");
            }}
          >
            Cấp
          </button>
        </div>
        )}
      </td>
    </tr>
  );
}

function CreateEventForm() {
  const { runTx } = useWeb3();
  const [f, setF] = useState(DEFAULT_FORM);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    let params;
    try {
      params = {
        name: f.name.trim(),
        metadataURI: f.metadataURI.trim(),
        startTime: Math.floor(new Date(f.start).getTime() / 1000),
        transferLockPeriod: Math.round(Number(f.lockHours) * 3600),
        price: parseEther(f.price.replace(",", ".")),
        maxSupply: Number(f.maxSupply),
        maxPerWallet: Number(f.maxPerWallet),
        resaleCapBps: Math.round(Number(f.capPercent) * 100),
        royaltyBps: Math.round(Number(f.royaltyPercent) * 100),
      };
    } catch {
      return;
    }
    const ok = await runTx("Tạo sự kiện", (c) => c.ticket.createEvent(params));
    if (ok) setF(DEFAULT_FORM());
  }

  const field = (k, label, props = {}) => (
    <label className="field" htmlFor={`ev-${k}`}>
      <span>{label}</span>
      <input id={`ev-${k}`} value={f[k]} onChange={set(k)} required {...props} />
    </label>
  );

  return (
    <form className="panel form" onSubmit={submit}>
      <h2>Tạo sự kiện mới</h2>
      {field("name", "Tên sự kiện", { placeholder: "Live Concert Hà Nội 2027" })}
      {field("metadataURI", "Metadata URI (IPFS)")}
      <div className="field-row">
        {field("start", "Thời điểm diễn ra", { type: "datetime-local" })}
        {field("price", "Giá vé (ETH)", { inputMode: "decimal" })}
      </div>
      <div className="field-row">
        {field("maxSupply", "Tổng số vé", { type: "number", min: 1 })}
        {field("maxPerWallet", "Tối đa mỗi ví (C1)", { type: "number", min: 1 })}
      </div>
      <div className="field-row">
        {field("capPercent", "Giá trần bán lại % (C3)", { type: "number", min: 100, max: 200, step: 1 })}
        {field("royaltyPercent", "Royalty % (C4)", { type: "number", min: 0, max: 20, step: 0.5 })}
      </div>
      {field("lockHours", "Khóa chuyển nhượng trước giờ diễn, giờ (C5)", { type: "number", min: 0 })}
      <button className="btn" type="submit">
        Tạo sự kiện
      </button>
    </form>
  );
}

function GrantRoleForm({ role }) {
  const { runTx } = useWeb3();
  const [addr, setAddr] = useState("");
  return (
    <form
      className="panel form"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await runTx("Cấp quyền ban tổ chức", (c) => c.ticket.grantRole(role, addr));
        if (ok) setAddr("");
      }}
    >
      <h2>Quản trị: cấp quyền ban tổ chức</h2>
      <p className="muted">Chỉ ví có ORGANIZER_ROLE mới tạo được sự kiện.</p>
      <label className="field" htmlFor="grant-addr">
        <span>Địa chỉ ví</span>
        <input id="grant-addr" value={addr} onChange={(e) => setAddr(e.target.value.trim())} placeholder="0x…" />
      </label>
      <button className="btn" type="submit" disabled={!isAddress(addr)}>
        Cấp quyền
      </button>
    </form>
  );
}
