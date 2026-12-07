// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {EventTicket} from "./EventTicket.sol";

/**
 * @title TicketMarketplace
 * @notice Chợ bán lại vé chính thức. Vé vẫn nằm trong ví người bán khi niêm yết
 *         (không escrow), chỉ được chuyển khi có người mua.
 *  - C3: giá niêm yết <= giá trần do ban tổ chức đặt
 *  - C4: tự động trích royalty (ERC-2981) cho ban tổ chức
 *  - C1, C5, C8 được EventTicket kiểm tra lại khi chuyển vé
 */
contract TicketMarketplace is ReentrancyGuard {
    struct Listing {
        address seller;
        uint256 price;
    }

    EventTicket public immutable ticket;

    mapping(uint256 => Listing) public listings;
    mapping(address => uint256) public pendingWithdrawals;

    event TicketListed(uint256 indexed tokenId, address indexed seller, uint256 price);
    event ListingCancelled(uint256 indexed tokenId, address indexed seller);
    event TicketResold(
        uint256 indexed tokenId,
        address indexed seller,
        address indexed buyer,
        uint256 price,
        uint256 royalty
    );
    event Withdrawn(address indexed account, uint256 amount);

    error NotTicketOwner();
    error InvalidPrice();
    error PriceAboveCap(uint256 price, uint256 cap);
    error NotTransferable();
    error NotListed();
    error NotSeller();
    error WrongPayment(uint256 expected, uint256 received);
    error CannotBuyOwnTicket();
    error StaleListing();
    error NothingToWithdraw();
    error WithdrawFailed();

    constructor(EventTicket ticket_) {
        ticket = ticket_;
    }

    function list(uint256 tokenId, uint256 price) external {
        if (ticket.ownerOf(tokenId) != msg.sender) revert NotTicketOwner();
        if (price == 0) revert InvalidPrice();
        uint256 cap = ticket.maxResalePrice(tokenId);
        if (price > cap) revert PriceAboveCap(price, cap); // C3
        if (!ticket.isTransferable(tokenId)) revert NotTransferable(); // C5, C8

        listings[tokenId] = Listing(msg.sender, price);
        emit TicketListed(tokenId, msg.sender, price);
    }

    function cancel(uint256 tokenId) external {
        if (listings[tokenId].seller != msg.sender) revert NotSeller();
        delete listings[tokenId];
        emit ListingCancelled(tokenId, msg.sender);
    }

    function buy(uint256 tokenId) external payable nonReentrant {
        Listing memory l = listings[tokenId];
        if (l.seller == address(0)) revert NotListed();
        if (msg.sender == l.seller) revert CannotBuyOwnTicket();
        if (msg.value != l.price) revert WrongPayment(l.price, msg.value);
        if (ticket.ownerOf(tokenId) != l.seller) revert StaleListing();

        // Effects
        delete listings[tokenId];
        (address organizer, uint256 royalty) = ticket.royaltyInfo(tokenId, l.price); // C4
        pendingWithdrawals[organizer] += royalty;
        pendingWithdrawals[l.seller] += l.price - royalty;

        // Interaction: EventTicket kiểm tra C1 (giới hạn ví người mua), C5, C8
        ticket.transferFrom(l.seller, msg.sender, tokenId);

        emit TicketResold(tokenId, l.seller, msg.sender, l.price, royalty);
    }

    function withdraw() external nonReentrant {
        uint256 amount = pendingWithdrawals[msg.sender];
        if (amount == 0) revert NothingToWithdraw();
        pendingWithdrawals[msg.sender] = 0;
        (bool ok, ) = payable(msg.sender).call{value: amount}("");
        if (!ok) revert WithdrawFailed();
        emit Withdrawn(msg.sender, amount);
    }
}
