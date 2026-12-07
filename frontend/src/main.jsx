import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles.css";

// Không dùng StrictMode để camera quét QR không bị khởi tạo hai lần khi dev.
createRoot(document.getElementById("root")).render(<App />);
