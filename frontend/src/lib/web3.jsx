import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { BrowserProvider, Contract, JsonRpcProvider, getAddress } from "ethers";
import deployments from "../contracts/deployments.json";
import { decodeError } from "./errors";

export const CHAINS = {
  31337: { name: "Hardhat Local", rpcUrl: "http://127.0.0.1:8545", currency: "ETH" },
  11155111: { name: "Sepolia", rpcUrl: "https://rpc.sepolia.org", currency: "ETH" },
  80002: { name: "Polygon Amoy", rpcUrl: "https://rpc-amoy.polygon.technology", currency: "POL" },
};

const DEFAULT_CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID || 31337);
const DEFAULT_RPC = import.meta.env.VITE_RPC_URL || CHAINS[DEFAULT_CHAIN_ID]?.rpcUrl || "http://127.0.0.1:8545";

const Web3Context = createContext(null);
export const useWeb3 = () => useContext(Web3Context);

export function Web3Provider({ children }) {
  const [account, setAccount] = useState(null);
  const [walletChainId, setWalletChainId] = useState(null);
  const [browserProvider, setBrowserProvider] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [toasts, setToasts] = useState([]);
  const toastSeq = useRef(0);

  const fallbackProvider = useMemo(
    () => new JsonRpcProvider(DEFAULT_RPC, DEFAULT_CHAIN_ID, { staticNetwork: true }),
    []
  );

  const connected = !!account && !!browserProvider && walletChainId != null;
  const chainId = connected ? walletChainId : DEFAULT_CHAIN_ID;
  const deployment = deployments[String(chainId)] || null;
  const readProvider = connected ? browserProvider : fallbackProvider;

  const contracts = useMemo(() => {
    if (!deployment) return null;
    return {
      ticket: new Contract(deployment.EventTicket.address, deployment.EventTicket.abi, readProvider),
      market: new Contract(deployment.TicketMarketplace.address, deployment.TicketMarketplace.abi, readProvider),
    };
  }, [deployment, readProvider]);

  // ---------------- Toasts ----------------
  const dismissToast = useCallback((id) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const setToast = useCallback(
    (id, kind, text) => {
      setToasts((ts) => {
        const rest = ts.filter((t) => t.id !== id);
        return [...rest, { id, kind, text }];
      });
      if (kind !== "pending") setTimeout(() => dismissToast(id), 7000);
    },
    [dismissToast]
  );
  const pushToast = useCallback(
    (kind, text) => {
      const id = ++toastSeq.current;
      setToast(id, kind, text);
      return id;
    },
    [setToast]
  );

  // ---------------- Wallet ----------------
  const setupWallet = useCallback(
    async (request) => {
      if (!window.ethereum) {
        if (request)
          pushToast(
            "error",
            "Trình duyệt này không có MetaMask. Hãy mở trang bằng Chrome/Edge/Firefox đã cài tiện ích MetaMask (metamask.io), rồi tải lại trang."
          );
        return;
      }
      const bp = new BrowserProvider(window.ethereum);
      const accounts = await bp.send(request ? "eth_requestAccounts" : "eth_accounts", []);
      if (!accounts.length) return;
      const net = await bp.getNetwork();
      setBrowserProvider(bp);
      setWalletChainId(Number(net.chainId));
      setAccount(getAddress(accounts[0]));
    },
    [pushToast]
  );

  useEffect(() => {
    setupWallet(false).catch(() => {});
    const eth = window.ethereum;
    if (!eth?.on) return;
    const onAccounts = (accs) => {
      if (accs.length) setupWallet(false).catch(() => {});
      else setAccount(null);
    };
    const onChain = (hex) => {
      setBrowserProvider(new BrowserProvider(eth));
      setWalletChainId(parseInt(hex, 16));
    };
    eth.on("accountsChanged", onAccounts);
    eth.on("chainChanged", onChain);
    return () => {
      eth.removeListener?.("accountsChanged", onAccounts);
      eth.removeListener?.("chainChanged", onChain);
    };
  }, [setupWallet]);

  const connect = useCallback(
    () => setupWallet(true).catch((e) => pushToast("error", decodeError(e))),
    [setupWallet, pushToast]
  );
  const disconnect = useCallback(() => setAccount(null), []);

  const switchChain = useCallback(
    async (id) => {
      const hex = "0x" + Number(id).toString(16);
      try {
        await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] });
      } catch (e) {
        const code = e?.code ?? e?.data?.originalError?.code;
        if (code === 4902 && CHAINS[id]) {
          const c = CHAINS[id];
          await window.ethereum.request({
            method: "wallet_addEthereumChain",
            params: [
              {
                chainId: hex,
                chainName: c.name,
                rpcUrls: [c.rpcUrl],
                nativeCurrency: { name: c.currency, symbol: c.currency, decimals: 18 },
              },
            ],
          });
        } else {
          pushToast("error", decodeError(e));
        }
      }
    },
    [pushToast]
  );

  const getSigner = useCallback(async () => {
    if (!browserProvider) throw new Error("Chưa kết nối ví");
    return browserProvider.getSigner();
  }, [browserProvider]);

  const refresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  /** Gửi giao dịch: fn nhận {ticket, market} đã gắn signer và trả về tx. */
  const runTx = useCallback(
    async (label, fn) => {
      if (!connected || !contracts) {
        pushToast("error", "Hãy kết nối ví và chọn đúng mạng trước.");
        return null;
      }
      const id = pushToast("pending", `${label}: chờ xác nhận trong ví…`);
      try {
        const signer = await browserProvider.getSigner();
        const w = { ticket: contracts.ticket.connect(signer), market: contracts.market.connect(signer) };
        const tx = await fn(w);
        setToast(id, "pending", `${label}: đang chờ ghi vào block…`);
        const receipt = await tx.wait();
        setToast(id, "success", `${label}: thành công · gas ${receipt.gasUsed.toLocaleString("vi-VN")}`);
        setRefreshKey((k) => k + 1);
        return receipt;
      } catch (e) {
        setToast(id, "error", `${label}: ${decodeError(e, [contracts.ticket.interface, contracts.market.interface])}`);
        return null;
      }
    },
    [connected, contracts, browserProvider, pushToast, setToast]
  );

  const value = {
    account,
    connected,
    chainId,
    walletChainId,
    defaultChainId: DEFAULT_CHAIN_ID,
    deployment,
    contracts,
    connect,
    disconnect,
    switchChain,
    getSigner,
    runTx,
    refresh,
    refreshKey,
    toasts,
    pushToast,
    dismissToast,
    hasWallet: typeof window !== "undefined" && !!window.ethereum,
    supportedChainIds: Object.keys(deployments).map(Number),
  };

  return <Web3Context.Provider value={value}>{children}</Web3Context.Provider>;
}
