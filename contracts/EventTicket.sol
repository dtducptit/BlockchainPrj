// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {ERC2981} from "@openzeppelin/contracts/token/common/ERC2981.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/**
 * @title EventTicket
 * @notice Vé sự kiện dạng NFT (ERC-721) với các cơ chế chống phe vé:
 *  C1 - Giới hạn số vé mỗi ví đang nắm giữ cho một sự kiện
 *  C2 - Chỉ được chuyển nhượng thông qua marketplace chính thức
 *  C3 - Giá trần bán lại (thực thi tại marketplace, tham số lưu ở đây)
 *  C4 - Royalty cho ban tổ chức theo chuẩn ERC-2981
 *  C5 - Khóa chuyển nhượng trong khoảng thời gian trước sự kiện
 *  C6 - Quyền sở hữu xác minh được on-chain (chống vé giả)
 *  C7 - Soát vé bằng QR động có chữ ký của chủ vé, hết hạn sau QR_VALIDITY giây
 *  C8 - Vé đã soát (used) không thể dùng lại hay chuyển nhượng
 */
contract EventTicket is ERC721, ERC2981, AccessControl, ReentrancyGuard {
    // ------------------------------------------------------------------
    // Hằng số & vai trò
    // ------------------------------------------------------------------
    bytes32 public constant ORGANIZER_ROLE = keccak256("ORGANIZER_ROLE");

    uint16 public constant BPS_DENOMINATOR = 10_000;
    uint16 public constant MIN_RESALE_CAP_BPS = 10_000; // >= 100% giá gốc
    uint16 public constant MAX_RESALE_CAP_BPS = 20_000; // <= 200% giá gốc
    uint16 public constant MAX_ROYALTY_BPS = 2_000; // <= 20%

    /// @notice Thời gian hiệu lực của một mã QR (giây)
    uint256 public constant QR_VALIDITY = 120;
    /// @notice Độ lệch đồng hồ cho phép giữa thiết bị khách và blockchain (giây)
    uint256 public constant CLOCK_SKEW = 60;

    // ------------------------------------------------------------------
    // Cấu trúc dữ liệu
    // ------------------------------------------------------------------
    struct EventParams {
        string name;
        string metadataURI; // ipfs://...
        uint64 startTime;
        uint64 transferLockPeriod; // giây trước startTime bị khóa chuyển nhượng
        uint128 price; // giá gốc (wei)
        uint32 maxSupply;
        uint16 maxPerWallet;
        uint16 resaleCapBps;
        uint16 royaltyBps;
    }

    struct EventInfo {
        string name;
        string metadataURI;
        address organizer;
        uint64 startTime;
        uint64 transferLockPeriod;
        uint128 price;
        uint32 maxSupply;
        uint32 sold;
        uint16 maxPerWallet;
        uint16 resaleCapBps;
        uint16 royaltyBps;
        bool active;
    }

    struct Ticket {
        uint256 eventId;
        bool used;
    }

    // ------------------------------------------------------------------
    // Trạng thái
    // ------------------------------------------------------------------
    uint256 public eventCount; // eventId bắt đầu từ 1
    uint256 public totalMinted; // tokenId bắt đầu từ 1
    address public marketplace;

    mapping(uint256 => EventInfo) private _events;
    mapping(uint256 => Ticket) public tickets;
    /// @dev eventId => ví => số vé đang nắm giữ (C1)
    mapping(uint256 => mapping(address => uint256)) public heldCount;
    /// @dev eventId => ví => có quyền soát vé
    mapping(uint256 => mapping(address => bool)) public isChecker;
    /// @dev Pull-payment: số tiền mỗi địa chỉ được rút
    mapping(address => uint256) public pendingWithdrawals;

    // ------------------------------------------------------------------
    // Events
    // ------------------------------------------------------------------
    event EventCreated(uint256 indexed eventId, address indexed organizer, string name, uint256 price, uint256 maxSupply);
    event EventStatusChanged(uint256 indexed eventId, bool active);
    event CheckerUpdated(uint256 indexed eventId, address indexed checker, bool allowed);
    event TicketPurchased(uint256 indexed eventId, address indexed buyer, uint256 firstTokenId, uint256 quantity, uint256 paid);
    event TicketUsed(uint256 indexed tokenId, uint256 indexed eventId, address indexed holder, address checker);
    event MarketplaceUpdated(address indexed marketplace);
    event Withdrawn(address indexed account, uint256 amount);

    // ------------------------------------------------------------------
    // Errors
    // ------------------------------------------------------------------
    error InvalidEventParams();
    error EventNotFound();
    error NotEventOrganizer();
    error EventNotActive();
    error SalesClosed();
    error InvalidQuantity();
    error SoldOut();
    error WrongPayment(uint256 expected, uint256 received);
    error ExceedsWalletLimit();
    error TransferOnlyViaMarketplace();
    error TransferLocked();
    error TicketAlreadyUsed();
    error NotChecker();
    error QRExpired();
    error InvalidSignature();
    error NothingToWithdraw();
    error WithdrawFailed();
    error ZeroAddress();

    // ------------------------------------------------------------------
    // Modifiers
    // ------------------------------------------------------------------
    modifier onlyEventOrganizer(uint256 eventId) {
        if (_events[eventId].organizer == address(0)) revert EventNotFound();
        if (_events[eventId].organizer != msg.sender) revert NotEventOrganizer();
        _;
    }

    constructor(address admin) ERC721("Event Ticket", "ETIX") {
        if (admin == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ORGANIZER_ROLE, admin);
    }

    // ==================================================================
    // Quản trị
    // ==================================================================

    /// @notice Đặt địa chỉ marketplace chính thức (duy nhất được phép chuyển vé)
    function setMarketplace(address marketplace_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (marketplace_ == address(0)) revert ZeroAddress();
        marketplace = marketplace_;
        emit MarketplaceUpdated(marketplace_);
    }

    // ==================================================================
    // Ban tổ chức
    // ==================================================================

    function createEvent(EventParams calldata p) external onlyRole(ORGANIZER_ROLE) returns (uint256 eventId) {
        if (
            bytes(p.name).length == 0 ||
            p.startTime <= block.timestamp ||
            p.maxSupply == 0 ||
            p.maxPerWallet == 0 ||
            p.resaleCapBps < MIN_RESALE_CAP_BPS ||
            p.resaleCapBps > MAX_RESALE_CAP_BPS ||
            p.royaltyBps > MAX_ROYALTY_BPS
        ) revert InvalidEventParams();

        eventId = ++eventCount;
        _events[eventId] = EventInfo({
            name: p.name,
            metadataURI: p.metadataURI,
            organizer: msg.sender,
            startTime: p.startTime,
            transferLockPeriod: p.transferLockPeriod,
            price: p.price,
            maxSupply: p.maxSupply,
            sold: 0,
            maxPerWallet: p.maxPerWallet,
            resaleCapBps: p.resaleCapBps,
            royaltyBps: p.royaltyBps,
            active: true
        });

        emit EventCreated(eventId, msg.sender, p.name, p.price, p.maxSupply);
    }

    function setEventActive(uint256 eventId, bool active) external onlyEventOrganizer(eventId) {
        _events[eventId].active = active;
        emit EventStatusChanged(eventId, active);
    }

    function setChecker(uint256 eventId, address checker, bool allowed) external onlyEventOrganizer(eventId) {
        if (checker == address(0)) revert ZeroAddress();
        isChecker[eventId][checker] = allowed;
        emit CheckerUpdated(eventId, checker, allowed);
    }

    // ==================================================================
    // Mua vé sơ cấp
    // ==================================================================

    function buyTicket(uint256 eventId, uint256 quantity) external payable nonReentrant {
        EventInfo storage e = _events[eventId];
        if (e.organizer == address(0)) revert EventNotFound();
        if (!e.active) revert EventNotActive();
        if (block.timestamp >= e.startTime) revert SalesClosed();
        if (quantity == 0) revert InvalidQuantity();
        if (e.sold + quantity > e.maxSupply) revert SoldOut();

        uint256 cost = uint256(e.price) * quantity;
        if (msg.value != cost) revert WrongPayment(cost, msg.value);

        // Effects
        e.sold += uint32(quantity);
        pendingWithdrawals[e.organizer] += cost;

        uint256 firstTokenId = totalMinted + 1;
        totalMinted += quantity;

        // Interactions (mint; giới hạn C1 được kiểm tra trong _update)
        for (uint256 i = 0; i < quantity; i++) {
            uint256 tokenId = firstTokenId + i;
            tickets[tokenId].eventId = eventId; // phải gán trước khi mint
            _safeMint(msg.sender, tokenId);
        }

        emit TicketPurchased(eventId, msg.sender, firstTokenId, quantity, cost);
    }

    // ==================================================================
    // Soát vé (C7, C8)
    // ==================================================================

    /// @notice Thông điệp mà chủ vé ký để tạo QR động
    function checkInMessageHash(uint256 tokenId, uint256 timestamp) public view returns (bytes32) {
        return keccak256(abi.encodePacked(address(this), block.chainid, tokenId, timestamp));
    }

    /**
     * @notice Nhân viên soát vé gửi dữ liệu QR (tokenId, timestamp, chữ ký của chủ vé).
     *         Hợp đồng tự xác minh chữ ký, nên nhân viên không thể đánh dấu tùy ý vé của người khác.
     */
    function checkIn(uint256 tokenId, uint256 timestamp, bytes calldata signature) external {
        address holder = _requireOwned(tokenId);
        Ticket storage t = tickets[tokenId];

        if (!isChecker[t.eventId][msg.sender]) revert NotChecker();
        if (t.used) revert TicketAlreadyUsed();
        if (timestamp > block.timestamp + CLOCK_SKEW || block.timestamp > timestamp + QR_VALIDITY) revert QRExpired();

        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(checkInMessageHash(tokenId, timestamp));
        (address signer, ECDSA.RecoverError err, ) = ECDSA.tryRecover(digest, signature);
        if (err != ECDSA.RecoverError.NoError || signer != holder) revert InvalidSignature();

        t.used = true;
        emit TicketUsed(tokenId, t.eventId, holder, msg.sender);
    }

    // ==================================================================
    // Rút tiền (pull payment)
    // ==================================================================

    function withdraw() external nonReentrant {
        uint256 amount = pendingWithdrawals[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        pendingWithdrawals[msg.sender] = 0;
        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        if (!ok) revert WithdrawFailed();
        emit Withdrawn(msg.sender, amount);
    }

    // ==================================================================
    // View
    // ==================================================================

    function getEventInfo(uint256 eventId) external view returns (EventInfo memory) {
        if (_events[eventId].organizer == address(0)) revert EventNotFound();
        return _events[eventId];
    }

    function eventOf(uint256 tokenId) public view returns (uint256) {
        _requireOwned(tokenId);
        return tickets[tokenId].eventId;
    }

    /// @notice Giá bán lại tối đa của vé (C3)
    function maxResalePrice(uint256 tokenId) external view returns (uint256) {
        EventInfo storage e = _events[eventOf(tokenId)];
        return (uint256(e.price) * e.resaleCapBps) / BPS_DENOMINATOR;
    }

    /// @notice Vé hiện có thể chuyển nhượng (qua marketplace) hay không
    function isTransferable(uint256 tokenId) external view returns (bool) {
        uint256 eventId = eventOf(tokenId);
        return !tickets[tokenId].used && !_isLocked(eventId);
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        return _events[eventOf(tokenId)].metadataURI;
    }

    /// @notice ERC-2981: royalty trả cho ban tổ chức của sự kiện (C4)
    function royaltyInfo(uint256 tokenId, uint256 salePrice) public view override returns (address, uint256) {
        EventInfo storage e = _events[eventOf(tokenId)];
        return (e.organizer, (salePrice * e.royaltyBps) / BPS_DENOMINATOR);
    }

    /// @dev Marketplace chính thức được coi là operator của mọi chủ vé,
    ///      nên người bán không cần gọi approve trước khi niêm yết.
    function isApprovedForAll(address owner, address operator) public view override returns (bool) {
        if (operator != address(0) && operator == marketplace) return true;
        return super.isApprovedForAll(owner, operator);
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC721, ERC2981, AccessControl)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }

    // ==================================================================
    // Nội bộ
    // ==================================================================

    function _isLocked(uint256 eventId) internal view returns (bool) {
        EventInfo storage e = _events[eventId];
        return block.timestamp + e.transferLockPeriod >= e.startTime;
    }

    /**
     * @dev Điểm kiểm soát trung tâm: mọi mint / transfer đều đi qua đây (OpenZeppelin v5).
     *      Thực thi C1, C2, C5, C8.
     */
    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        address from = _ownerOf(tokenId);
        Ticket storage t = tickets[tokenId];
        uint256 eventId = t.eventId;

        if (from != address(0) && to != address(0)) {
            if (msg.sender != marketplace) revert TransferOnlyViaMarketplace(); // C2
            if (t.used) revert TicketAlreadyUsed(); // C8
            if (_isLocked(eventId)) revert TransferLocked(); // C5
        }

        if (to != address(0)) {
            uint256 held = heldCount[eventId][to] + 1;
            if (held > _events[eventId].maxPerWallet) revert ExceedsWalletLimit(); // C1
            heldCount[eventId][to] = held;
        }
        if (from != address(0)) {
            heldCount[eventId][from] -= 1;
        }

        return super._update(to, tokenId, auth);
    }
}
