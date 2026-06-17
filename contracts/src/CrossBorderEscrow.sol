// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/**
 * @title CrossBorderEscrow
 * @notice A smart contract facilitating cross-border e-commerce payments on Arc Blockchain.
 *         Supports Native USDC (18 decimals) or standard ERC-20 tokens (e.g. EURC, cirBTC).
 */
contract CrossBorderEscrow is ReentrancyGuard {
    using SafeERC20 for IERC20;
    enum OrderStatus {
        Created,      // 0 - Created (not paid)
        Paid,         // 1 - Paid (buyer deposited USDC)
        Shipped,      // 2 - Seller shipped the order
        Confirmed,    // 3 - Buyer confirmed delivery, funds ready to release
        Disputed,     // 4 - Buyer opened dispute
        Released,     // 5 - Funds released to seller
        Refunded      // 6 - Funds refunded to buyer
    }

    // State Variables
    address public immutable buyer;
    address public immutable seller;
    address public immutable arbitrator;
    address public immutable tokenAddress; // address(0) for Native USDC, otherwise ERC-20 token address
    
    uint256 public immutable amount;
    uint256 public immutable platformFeeBps; // platform fee in basis points (e.g. 100 = 1%)
    
    OrderStatus public status;
    uint256 public immutable createdAt;
    uint256 public immutable autoReleaseDeadline;
    
    string public orderId;
    string public metadata; // Product details / IPFS CID hash

    // Events
    event OrderCreated(address indexed buyer, address indexed seller, string orderId, uint256 amount);
    event OrderPaid(address indexed buyer, uint256 amount);
    event OrderShipped();
    event DeliveryConfirmed();
    event DisputeRaised();
    event DisputeResolved(bool releaseToSeller, address resolver);
    event FundsReleased(address indexed to, uint256 amount);
    event Refunded(address indexed to, uint256 amount);

    // Modifiers
    modifier onlyBuyer() {
        require(msg.sender == buyer, "Escrow: Only buyer can call");
        _;
    }

    modifier onlySeller() {
        require(msg.sender == seller, "Escrow: Only seller can call");
        _;
    }

    modifier onlyArbitrator() {
        require(msg.sender == arbitrator, "Escrow: Only arbitrator can call");
        _;
    }

    modifier inStatus(OrderStatus _status) {
        require(status == _status, "Escrow: Invalid status for this action");
        _;
    }

    modifier beforeDeadline() {
        require(block.timestamp < autoReleaseDeadline, "Escrow: Deadline already passed");
        _;
    }

    modifier afterDeadline() {
        require(block.timestamp >= autoReleaseDeadline, "Escrow: Deadline not yet passed");
        _;
    }

    modifier notFinalized() {
        require(
            status != OrderStatus.Released && status != OrderStatus.Refunded,
            "Escrow: Order already finalized"
        );
        _;
    }

    /**
     * @notice Constructor initializes the escrow contract and receives the buyer's deposit.
     * @param _buyer Address of the buyer.
     * @param _seller Address of the seller.
     * @param _arbitrator Address of the platform arbitrator (admin).
     * @param _platformFeeBps Platform fee in basis points (e.g., 100 = 1%).
     * @param _releaseDelay Delay duration in seconds until auto-release is eligible.
     * @param _orderId Unique identifier of the e-commerce order.
     * @param _metadata Metadata reference for the order.
     */
    constructor(
        address _buyer,
        address _seller,
        address _arbitrator,
        address _tokenAddress,
        uint256 _amount,
        uint256 _platformFeeBps,
        uint256 _releaseDelay,
        string memory _orderId,
        string memory _metadata
    ) payable {
        require(_buyer != address(0), "Escrow: Invalid buyer address");
        require(_seller != address(0), "Escrow: Invalid seller address");
        require(_arbitrator != address(0), "Escrow: Invalid arbitrator address");
        require(_platformFeeBps <= 1000, "Escrow: Platform fee exceeds maximum 10%");
        require(_amount > 0, "Escrow: Amount must be greater than 0");

        if (_tokenAddress == address(0)) {
            require(msg.value == _amount, "Escrow: Native deposit mismatch");
        } else {
            require(msg.value == 0, "Escrow: Native value sent for ERC-20 escrow");
        }

        buyer = _buyer;
        seller = _seller;
        arbitrator = _arbitrator;
        tokenAddress = _tokenAddress;
        amount = _amount;
        platformFeeBps = _platformFeeBps;
        status = OrderStatus.Paid;
        createdAt = block.timestamp;
        autoReleaseDeadline = block.timestamp + _releaseDelay;
        orderId = _orderId;
        metadata = _metadata;

        emit OrderCreated(_buyer, _seller, _orderId, _amount);
        emit OrderPaid(_buyer, _amount);
    }

    /**
     * @notice Seller marks the order as shipped.
     */
    function markShipped() external onlySeller inStatus(OrderStatus.Paid) {
        status = OrderStatus.Shipped;
        emit OrderShipped();
    }

    /**
     * @notice Buyer confirms delivery, releasing funds to the seller (minus platform fee).
     */
    function confirmDelivery() external onlyBuyer beforeDeadline notFinalized {
        require(
            status == OrderStatus.Paid || status == OrderStatus.Shipped,
            "Escrow: Invalid status to confirm delivery"
        );
        status = OrderStatus.Confirmed;
        emit DeliveryConfirmed();
        
        _releaseFunds(seller);
    }

    /**
     * @notice Buyer raises a dispute before the auto-release deadline.
     */
    function raiseDispute() external onlyBuyer beforeDeadline notFinalized {
        require(
            status == OrderStatus.Paid || status == OrderStatus.Shipped,
            "Escrow: Invalid status to raise dispute"
        );
        status = OrderStatus.Disputed;
        emit DisputeRaised();
    }

    /**
     * @notice Arbitrator resolves a dispute, choosing to release funds to the seller or refund the buyer.
     * @param releaseToSeller True if funds should go to seller, false for a buyer refund.
     */
    function resolveDispute(bool releaseToSeller) external onlyArbitrator inStatus(OrderStatus.Disputed) {
        emit DisputeResolved(releaseToSeller, msg.sender);
        if (releaseToSeller) {
            _releaseFunds(seller);
        } else {
            _refundFunds(buyer);
        }
    }

    /**
     * @notice Anyone can claim auto-release of funds to the seller once the deadline has passed,
     *         provided the order hasn't been disputed or finalized.
     */
    function claimAutoRelease() external afterDeadline notFinalized {
        require(
            status == OrderStatus.Paid || status == OrderStatus.Shipped,
            "Escrow: Order status must be Paid or Shipped"
        );
        _releaseFunds(seller);
    }

    /**
     * @notice Helper to get full order details in one RPC call.
     */
    function getOrderDetails()
        external
        view
        returns (
            address _buyer,
            address _seller,
            address _arbitrator,
            address _tokenAddress,
            uint256 _amount,
            uint256 _platformFeeBps,
            OrderStatus _status,
            uint256 _createdAt,
            uint256 _autoReleaseDeadline,
            string memory _orderId,
            string memory _metadata
        )
    {
        return (
            buyer,
            seller,
            arbitrator,
            tokenAddress,
            amount,
            platformFeeBps,
            status,
            createdAt,
            autoReleaseDeadline,
            orderId,
            metadata
        );
    }

    /**
     * @dev Internal function to release funds to the seller, taking the platform fee.
     *      Implements Checks-Effects-Interactions to prevent reentrancy.
     */
    function _releaseFunds(address recipient) internal nonReentrant {
        uint256 platformFee = (amount * platformFeeBps) / 10000;
        uint256 sellerAmount = amount - platformFee;

        // Effect
        status = OrderStatus.Released;

        // Interaction
        if (tokenAddress == address(0)) {
            // Native USDC
            if (platformFee > 0) {
                (bool feeSuccess, ) = arbitrator.call{value: platformFee}("");
                require(feeSuccess, "Escrow: Platform fee transfer failed");
            }

            (bool success, ) = recipient.call{value: sellerAmount}("");
            require(success, "Escrow: Seller payment transfer failed");
        } else {
            // ERC-20 Token (EURC, cirBTC, etc.)
            if (platformFee > 0) {
                IERC20(tokenAddress).safeTransfer(arbitrator, platformFee);
            }
            IERC20(tokenAddress).safeTransfer(recipient, sellerAmount);
        }

        emit FundsReleased(recipient, sellerAmount);
    }

    /**
     * @dev Internal function to refund funds to the buyer.
     *      Implements Checks-Effects-Interactions to prevent reentrancy.
     */
    function _refundFunds(address recipient) internal nonReentrant {
        // Effect
        status = OrderStatus.Refunded;

        // Interaction
        if (tokenAddress == address(0)) {
            // Native USDC
            (bool success, ) = recipient.call{value: amount}("");
            require(success, "Escrow: Buyer refund transfer failed");
        } else {
            // ERC-20 Token (EURC, cirBTC, etc.)
            IERC20(tokenAddress).safeTransfer(recipient, amount);
        }

        emit Refunded(recipient, amount);
    }
}
