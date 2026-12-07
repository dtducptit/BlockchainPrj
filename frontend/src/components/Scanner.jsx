import { useEffect, useRef } from "react";
import { Html5Qrcode } from "html5-qrcode";

/** Quét QR bằng camera; gọi onScan(text) một lần rồi dừng. */
export default function Scanner({ onScan, onError }) {
  const ref = useRef(null);
  const done = useRef(false);

  useEffect(() => {
    const qr = new Html5Qrcode("qr-reader", { verbose: false });
    ref.current = qr;
    qr.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: { width: 240, height: 240 } },
      (text) => {
        if (done.current) return;
        done.current = true;
        qr.stop().catch(() => {});
        onScan(text);
      },
      () => {}
    ).catch((e) => onError?.(e));

    return () => {
      if (qr.isScanning) qr.stop().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div id="qr-reader" className="scanner" />;
}
