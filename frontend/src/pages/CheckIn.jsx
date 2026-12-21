import { useState } from "react";
import { getBytes, verifyMessage } from "ethers";
import { useWeb3 } from "../lib/web3";
import { decodeError } from "../lib/errors";
import { QR_VALIDITY, checkInHash, sameAddr, short, useNow } from "../lib/data";
import Scanner from "../components/Scanner";
import { NeedWallet, NoDeployment } from "../components/Status";

/**
 * Soát vé: kiểm tra trước ở phía client (miễn phí) để nhân viên thấy ngay kết quả,
 * sau đó gửi checkIn() để hợp đồng xác minh lại chữ ký và đánh dấu vé đã dùng.
 */
export default function CheckIn() {
  const { contracts, account, deployment, chainId, runTx } = useWeb3();
  const [raw, setRaw] = useState("");
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState(null);
  const [admitted, setAdmitted] = useState(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(1000);

  if (!deployment) return <NoDeployment />;
  if (!account) return <NeedWallet what="soát vé (ví nhân viên được ban tổ chức cấp quyền)" />;

  async function verify(text) {
    setBusy(true);
    setAdmitted(null);
    const checks = [];
    const add = (ok, label, detail) => checks.push({ ok, label, detail });
    let p;
    try {
      p = JSON.parse(text);
      if (p.t !== "etix" || !p.s) throw new Error();
    } catch {
      setResult({ error: "Không đọc được mã QR: không phải mã vé của hệ thống." });
      setBusy(false);
      return;
    }

    try {
      add(
        sameAddr(p.c, deployment.EventTicket.address) && Number(p.n) === Number(chainId),
        "Đúng hợp đồng và mạng",
        `${short(p.c)} · chain ${p.n}`
      );

      let owner = null;
      try {
        owner = await contracts.ticket.ownerOf(p.id);
      } catch {
        /* vé không tồn tại */
      }
      add(!!owner, "Vé tồn tại trên blockchain (C6)", owner ? `Chủ vé ${short(owner)}` : "Không có vé này");

      let ev = null;
      let used = false;
      if (owner) {
        const t = await contracts.ticket.tickets(p.id);
        used = t.used;
        ev = await contracts.ticket.getEventInfo(t.eventId);
        const isChecker = await contracts.ticket.isChecker(t.eventId, account);
        add(isChecker, "Ví của bạn được quyền soát sự kiện này", isChecker ? ev.name : `Chưa được cấp quyền cho “${ev.name}”`);
        add(!ev.cancelled, "Sự kiện không bị hủy", ev.cancelled ? "Sự kiện đã hủy, vé chỉ còn giá trị hoàn tiền" : "Đang diễn ra theo lịch");
        add(!used, "Vé chưa được sử dụng (C8)", used ? "Vé đã vào cổng trước đó" : "Chưa dùng");
      }

      let signer = null;
      try {
        signer = verifyMessage(getBytes(checkInHash(p.c, p.n, p.id, p.ts)), p.s);
      } catch {
        /* chữ ký hỏng */
      }
      add(
        !!owner && sameAddr(signer, owner),
        "Chữ ký là của chủ vé hiện tại (C7)",
        signer ? `Người ký ${short(signer)}` : "Chữ ký không hợp lệ"
      );

      setResult({ p, checks, eventName: ev?.name, holder: owner });
    } catch (e) {
      setResult({ error: decodeError(e) });
    } finally {
      setBusy(false);
    }
  }

  async function admit() {
    const { p } = result;
    const ok = await runTx(`Soát vé #${p.id}`, (c) => c.ticket.checkIn(p.id, p.ts, p.s));
    setAdmitted(!!ok);
    if (ok) setResult({ ...result, checks: result.checks.map((c) => (c.label.includes("C8") ? { ...c, ok: false, detail: "Vừa vào cổng" } : c)) });
  }

  const age = result?.p ? now - result.p.ts : 0;
  const fresh = result?.p && age <= QR_VALIDITY && age >= -60;
  const allOk = result?.checks?.every((c) => c.ok) && fresh;

  return (
    <>
      <section className="page-head">
        <div>
          <h1>Soát vé tại cổng</h1>
          <p className="lede">
            Quét QR trên điện thoại của khách. Trên máy demo, hãy dán mã đã sao chép ở trang “Vé của tôi”.
          </p>
        </div>
      </section>

      <div className="checkin-grid">
        <section className="panel">
          <h2>Mã QR của khách</h2>
          {scanning ? (
            <>
              <Scanner
                onScan={(text) => {
                  setScanning(false);
                  setRaw(text);
                  verify(text);
                }}
                onError={(e) => {
                  setScanning(false);
                  setResult({ error: `Không mở được camera: ${e?.message || e}` });
                }}
              />
              <button className="btn btn-ghost" onClick={() => setScanning(false)}>
                Dừng quét
              </button>
            </>
          ) : (
            <>
              <label className="field" htmlFor="qr-raw">
                <span>Dữ liệu QR</span>
                <textarea
                  id="qr-raw"
                  rows={5}
                  value={raw}
                  onChange={(e) => setRaw(e.target.value)}
                  placeholder='{"t":"etix","c":"0x…","n":31337,"id":1,"ts":…,"s":"0x…"}'
                />
              </label>
              <div className="row">
                <button className="btn" onClick={() => verify(raw)} disabled={!raw.trim() || busy}>
                  {busy ? "Đang kiểm tra…" : "Kiểm tra mã"}
                </button>
                <button className="btn btn-ghost" onClick={() => setScanning(true)}>
                  Quét bằng camera
                </button>
              </div>
            </>
          )}
        </section>

        <section className={`panel verdict ${result ? (admitted ? "verdict-ok" : allOk ? "verdict-ready" : "verdict-bad") : ""}`}>
          {!result && <p className="muted">Kết quả kiểm tra sẽ hiện ở đây.</p>}
          {result?.error && <p className="text-bad">{result.error}</p>}
          {result?.checks && (
            <>
              <div className="verdict-head">
                <span className="tix-kicker">Vé #{result.p.id}</span>
                <h2>{admitted ? "Mời vào" : allOk ? "Hợp lệ" : "Không hợp lệ"}</h2>
                {result.eventName && <p>{result.eventName}</p>}
              </div>
              <ul className="checks">
                {result.checks.map((c) => (
                  <li key={c.label} className={c.ok ? "ok" : "bad"}>
                    <b>{c.label}</b>
                    <span>{c.detail}</span>
                  </li>
                ))}
                <li className={fresh ? "ok" : "bad"}>
                  <b>Mã còn hiệu lực (C7)</b>
                  <span>{fresh ? `Còn ${QR_VALIDITY - age}s` : `Tạo cách đây ${age}s, quá ${QR_VALIDITY}s`}</span>
                </li>
              </ul>
              {!admitted && (
                <button className="btn" onClick={admit} disabled={!allOk}>
                  Xác nhận cho vào (ghi lên blockchain)
                </button>
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}
