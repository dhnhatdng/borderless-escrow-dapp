// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {CrossBorderEscrow} from "./CrossBorderEscrow.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/**
 * @title EscrowFactory
 * @notice Factory contract to deploy and track CrossBorderEscrow instances.
 */
contract EscrowFactory {
    using SafeERC20 for IERC20;

    address[] public allEscrows;
    mapping(address => address[]) public buyerEscrows;
    mapping(address => address[]) public sellerEscrows;
    mapping(address => address[]) public arbitratorEscrows;

    event EscrowCreated(
        address indexed escrowAddress,
        address indexed buyer,
        address indexed seller,
        address arbitrator,
        string orderId,
        uint256 amount
    );

    /**
     * @notice Deploys a new CrossBorderEscrow contract and registers it under the buyer, seller, and arbitrator.
     * @param _seller Address of the merchant.
     * @param _arbitrator Address of the platform arbitrator.
     * @param _tokenAddress Address of the ERC-20 payment token (address(0) for native USDC).
     * @param _amount Amount of tokens/value to deposit.
     * @param _platformFeeBps Platform fee in basis points (e.g. 100 = 1%).
     * @param _releaseDelay Delay duration in seconds until auto-release can be claimed.
     * @param _orderId Unique identifier of the e-commerce order.
     * @param _metadata Metadata reference for the order.
     * @return Address of the deployed escrow contract.
     */
    function createEscrow(
        address _seller,
        address _arbitrator,
        address _tokenAddress,
        uint256 _amount,
        uint256 _platformFeeBps,
        uint256 _releaseDelay,
        string calldata _orderId,
        string calldata _metadata
    ) external payable returns (address) {
        if (_tokenAddress == address(0)) {
            require(msg.value == _amount && _amount > 0, "EscrowFactory: Native deposit mismatch");
        } else {
            require(msg.value == 0, "EscrowFactory: ERC-20 deposits must not send Native USDC");
            require(_amount > 0, "EscrowFactory: ERC-20 amount must be greater than 0");
            
            // Pull tokens from buyer to factory
            IERC20(_tokenAddress).safeTransferFrom(msg.sender, address(this), _amount);
        }

        // Deploy a new CrossBorderEscrow instance
        CrossBorderEscrow escrow = new CrossBorderEscrow{value: _tokenAddress == address(0) ? msg.value : 0}(
            msg.sender, // buyer
            _seller,
            _arbitrator,
            _tokenAddress,
            _amount,
            _platformFeeBps,
            _releaseDelay,
            _orderId,
            _metadata
        );
        
        address escrowAddress = address(escrow);

        if (_tokenAddress != address(0)) {
            // Transfer tokens from factory to the new escrow instance
            IERC20(_tokenAddress).safeTransfer(escrowAddress, _amount);
        }
        
        allEscrows.push(escrowAddress);
        buyerEscrows[msg.sender].push(escrowAddress);
        sellerEscrows[_seller].push(escrowAddress);
        arbitratorEscrows[_arbitrator].push(escrowAddress);
        
        emit EscrowCreated(escrowAddress, msg.sender, _seller, _arbitrator, _orderId, _amount);
        return escrowAddress;
    }

    /**
     * @notice Returns all escrow contract addresses created by a buyer.
     */
    function getBuyerEscrows(address _buyer) external view returns (address[] memory) {
        return buyerEscrows[_buyer];
    }

    /**
     * @notice Returns all escrow contract addresses associated with a seller.
     */
    function getSellerEscrows(address _seller) external view returns (address[] memory) {
        return sellerEscrows[_seller];
    }

    /**
     * @notice Returns all escrow contract addresses associated with an arbitrator.
     */
    function getArbitratorEscrows(address _arbitrator) external view returns (address[] memory) {
        return arbitratorEscrows[_arbitrator];
    }

    /**
     * @notice Returns all escrow contract addresses.
     */
    function getAllEscrows() external view returns (address[] memory) {
        return allEscrows;
    }

    /**
     * @notice Returns the total count of deployed escrows.
     */
    function getEscrowsCount() external view returns (uint256) {
        return allEscrows.length;
    }
}
