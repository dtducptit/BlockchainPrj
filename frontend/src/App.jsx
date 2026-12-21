import { HashRouter, Route, Routes } from "react-router-dom";
import { Web3Provider } from "./lib/web3";
import Header from "./components/Header";
import { Toasts } from "./components/Status";
import Events from "./pages/Events";
import MyTickets from "./pages/MyTickets";
import Market from "./pages/Market";
import Organizer from "./pages/Organizer";
import CheckIn from "./pages/CheckIn";

export default function App() {
  return (
    <Web3Provider>
      <HashRouter>
        <Header />
        <main className="band">
          <Routes>
            <Route path="/" element={<Events />} />
            <Route path="/my-tickets" element={<MyTickets />} />
            <Route path="/market" element={<Market />} />
            <Route path="/organizer" element={<Organizer />} />
            <Route path="/check-in" element={<CheckIn />} />
          </Routes>
        </main>
        <footer className="footer band">
          Blockchain và ứng dụng · Hệ thống vé sự kiện NFT chống phe vé · ERC-721 + ERC-2981 trên EVM
        </footer>
        <Toasts />
      </HashRouter>
    </Web3Provider>
  );
}
