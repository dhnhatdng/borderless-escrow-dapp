// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {EscrowFactory} from "../src/EscrowFactory.sol";
import {CrossBorderEscrow} from "../src/CrossBorderEscrow.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

contract MockERC20 is ERC20 {
    constructor() ERC20("Mock Token", "MCK") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/**
 * @title EscrowFactoryTest
 * @notice Tests the EscrowFactory deployment and indexing logic.
 */
contract EscrowFactoryTest is Test {
    EscrowFactory public factory;
    MockERC20 public mockToken;

    address payable public buyer = payable(makeAddr("buyer"));
    address payable public seller = payable(makeAddr("seller"));
    address payable public arbitrator = payable(makeAddr("arbitrator"));
    
    uint256 public constant DEPOSIT_AMOUNT = 50 ether;
    uint256 public constant FEE_BPS = 200; // 2% fee
    uint256 public constant RELEASE_DELAY = 3 days;
    string public constant ORDER_ID = "FACTORY-1";
    string public constant METADATA_CID = "CID-1";

    function setUp() public {
        factory = new EscrowFactory();
        mockToken = new MockERC20();
        vm.deal(buyer, DEPOSIT_AMOUNT * 2 + 10 ether);
        mockToken.mint(buyer, DEPOSIT_AMOUNT * 2);
    }

    /**
     * @notice Verifies creating an escrow through the factory registers it correctly for all parties (Native USDC).
     */
    function testCreateEscrow() public {
        vm.prank(buyer);
        address escrowAddr = factory.createEscrow{value: DEPOSIT_AMOUNT}(
            seller,
            arbitrator,
            address(0), // Native USDC
            DEPOSIT_AMOUNT,
            FEE_BPS,
            RELEASE_DELAY,
            ORDER_ID,
            METADATA_CID
        );

        assertTrue(escrowAddr != address(0));
        assertEq(factory.getEscrowsCount(), 1);
        assertEq(factory.getAllEscrows()[0], escrowAddr);
        assertEq(factory.getBuyerEscrows(buyer)[0], escrowAddr);
        assertEq(factory.getSellerEscrows(seller)[0], escrowAddr);
        assertEq(factory.getArbitratorEscrows(arbitrator)[0], escrowAddr);

        // Verify the state of the deployed CrossBorderEscrow instance
        CrossBorderEscrow escrow = CrossBorderEscrow(escrowAddr);
        assertEq(escrow.buyer(), buyer);
        assertEq(escrow.seller(), seller);
        assertEq(escrow.arbitrator(), arbitrator);
        assertEq(escrow.tokenAddress(), address(0));
        assertEq(escrow.amount(), DEPOSIT_AMOUNT);
        assertEq(uint256(escrow.status()), uint256(CrossBorderEscrow.OrderStatus.Paid));
    }

    /**
     * @notice Verifies creating an escrow using an ERC-20 token.
     */
    function testCreateEscrowERC20() public {
        // Step 1: Approve factory to pull tokens
        vm.startPrank(buyer);
        mockToken.approve(address(factory), DEPOSIT_AMOUNT);

        // Step 2: Deploy escrow
        address escrowAddr = factory.createEscrow(
            seller,
            arbitrator,
            address(mockToken),
            DEPOSIT_AMOUNT,
            FEE_BPS,
            RELEASE_DELAY,
            "FACTORY-ERC20",
            "CID-ERC20"
        );
        vm.stopPrank();

        assertTrue(escrowAddr != address(0));
        assertEq(mockToken.balanceOf(escrowAddr), DEPOSIT_AMOUNT);

        // Verify escrow contract states
        CrossBorderEscrow escrow = CrossBorderEscrow(escrowAddr);
        assertEq(escrow.tokenAddress(), address(mockToken));
        assertEq(escrow.amount(), DEPOSIT_AMOUNT);

        // Step 3: Test release of ERC-20 tokens
        uint256 expectedFee = (DEPOSIT_AMOUNT * FEE_BPS) / 10000;
        uint256 expectedSellerAmount = DEPOSIT_AMOUNT - expectedFee;

        vm.prank(buyer);
        escrow.confirmDelivery();

        assertEq(mockToken.balanceOf(seller), expectedSellerAmount);
        assertEq(mockToken.balanceOf(arbitrator), expectedFee);
    }
}
