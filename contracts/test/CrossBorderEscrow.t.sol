// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {CrossBorderEscrow} from "../src/CrossBorderEscrow.sol";

contract ReentrantAttacker {
    CrossBorderEscrow public escrow;
    bool public callAgain;

    function setEscrow(address payable _escrow) external {
        escrow = CrossBorderEscrow(_escrow);
    }

    function setCallAgain(bool _val) external {
        callAgain = _val;
    }

    // Attempt to re-enter during the native value transfer
    receive() external payable {
        if (callAgain) {
            callAgain = false;
            // Attempt to trigger claimAutoRelease again (re-entrancy)
            escrow.claimAutoRelease();
        }
    }
}

contract CrossBorderEscrowTest is Test {
    CrossBorderEscrow public escrow;
    
    address payable public buyer = payable(makeAddr("buyer"));
    address payable public seller = payable(makeAddr("seller"));
    address payable public arbitrator = payable(makeAddr("arbitrator"));
    
    uint256 public constant DEPOSIT_AMOUNT = 100 ether; // Native USDC (18 decimals)
    uint256 public constant FEE_BPS = 150; // 1.5% platform fee
    uint256 public constant RELEASE_DELAY = 7 days;
    string public constant ORDER_ID = "ORD-123456";
    string public constant METADATA_CID = "QmXoypizjW3WknFiJnKLwHCnL72vedxjQkDDP1mXWo6uco";

    function setUp() public {
        // Provide balances
        vm.deal(buyer, DEPOSIT_AMOUNT + 10 ether);
        vm.deal(seller, 0);
        vm.deal(arbitrator, 0);

        // Buyer deploys the escrow contract and pays the deposit amount
        vm.prank(buyer);
        escrow = new CrossBorderEscrow{value: DEPOSIT_AMOUNT}(
            buyer,
            seller,
            arbitrator,
            address(0), // tokenAddress (address(0) for Native USDC)
            DEPOSIT_AMOUNT, // amount
            FEE_BPS,
            RELEASE_DELAY,
            ORDER_ID,
            METADATA_CID
        );
    }

    function testDeployment() public view {
        assertEq(escrow.buyer(), buyer);
        assertEq(escrow.seller(), seller);
        assertEq(escrow.arbitrator(), arbitrator);
        assertEq(escrow.amount(), DEPOSIT_AMOUNT);
        assertEq(escrow.platformFeeBps(), FEE_BPS);
        assertEq(uint256(escrow.status()), uint256(CrossBorderEscrow.OrderStatus.Paid));
        assertEq(escrow.autoReleaseDeadline(), block.timestamp + RELEASE_DELAY);
        assertEq(escrow.orderId(), ORDER_ID);
        assertEq(escrow.metadata(), METADATA_CID);
    }

    function testMarkShipped() public {
        // Non-seller cannot mark shipped
        vm.prank(buyer);
        vm.expectRevert("Escrow: Only seller can call");
        escrow.markShipped();

        // Seller marks shipped
        vm.prank(seller);
        escrow.markShipped();
        assertEq(uint256(escrow.status()), uint256(CrossBorderEscrow.OrderStatus.Shipped));
    }

    function testConfirmDeliveryHappyPath() public {
        uint256 expectedFee = (DEPOSIT_AMOUNT * FEE_BPS) / 10000;
        uint256 expectedSellerAmount = DEPOSIT_AMOUNT - expectedFee;

        // Buyer confirms delivery
        vm.prank(buyer);
        escrow.confirmDelivery();

        assertEq(uint256(escrow.status()), uint256(CrossBorderEscrow.OrderStatus.Released));
        assertEq(seller.balance, expectedSellerAmount);
        assertEq(arbitrator.balance, expectedFee);
        assertEq(address(escrow).balance, 0);
    }

    function testConfirmDeliveryOnlyBuyer() public {
        vm.prank(seller);
        vm.expectRevert("Escrow: Only buyer can call");
        escrow.confirmDelivery();
    }

    function testConfirmDeliveryAlreadyFinalized() public {
        // First release
        vm.prank(buyer);
        escrow.confirmDelivery();

        // Second call should revert due to notFinalized modifier
        vm.prank(buyer);
        vm.expectRevert("Escrow: Order already finalized");
        escrow.confirmDelivery();
    }

    function testClaimAutoReleaseSuccess() public {
        uint256 expectedFee = (DEPOSIT_AMOUNT * FEE_BPS) / 10000;
        uint256 expectedSellerAmount = DEPOSIT_AMOUNT - expectedFee;

        // Try auto release before deadline -> should revert
        vm.expectRevert("Escrow: Deadline not yet passed");
        escrow.claimAutoRelease();

        // Warp time past deadline
        vm.warp(block.timestamp + RELEASE_DELAY + 1 seconds);

        // Claim auto release (can be called by anyone, e.g. seller)
        vm.prank(seller);
        escrow.claimAutoRelease();

        assertEq(uint256(escrow.status()), uint256(CrossBorderEscrow.OrderStatus.Released));
        assertEq(seller.balance, expectedSellerAmount);
        assertEq(arbitrator.balance, expectedFee);
    }

    function testDisputeResolveToSeller() public {
        uint256 expectedFee = (DEPOSIT_AMOUNT * FEE_BPS) / 10000;
        uint256 expectedSellerAmount = DEPOSIT_AMOUNT - expectedFee;

        // Buyer raises dispute
        vm.prank(buyer);
        escrow.raiseDispute();
        assertEq(uint256(escrow.status()), uint256(CrossBorderEscrow.OrderStatus.Disputed));

        // Arbitrator resolves in favor of seller
        vm.prank(arbitrator);
        escrow.resolveDispute(true);

        assertEq(uint256(escrow.status()), uint256(CrossBorderEscrow.OrderStatus.Released));
        assertEq(seller.balance, expectedSellerAmount);
        assertEq(arbitrator.balance, expectedFee);
    }

    function testDisputeResolveToBuyer() public {
        // Buyer raises dispute
        vm.prank(buyer);
        escrow.raiseDispute();

        uint256 buyerBalanceBefore = buyer.balance;

        // Arbitrator resolves in favor of buyer (refund)
        vm.prank(arbitrator);
        escrow.resolveDispute(false);

        assertEq(uint256(escrow.status()), uint256(CrossBorderEscrow.OrderStatus.Refunded));
        assertEq(buyer.balance, buyerBalanceBefore + DEPOSIT_AMOUNT);
        assertEq(seller.balance, 0);
        assertEq(arbitrator.balance, 0);
    }

    function testDisputeOnlyArbitrator() public {
        vm.prank(buyer);
        escrow.raiseDispute();

        // Non-arbitrator resolves dispute -> should revert
        vm.prank(buyer);
        vm.expectRevert("Escrow: Only arbitrator can call");
        escrow.resolveDispute(true);
    }

    function testDisputeAfterDeadlineReverts() public {
        // Warp time past deadline
        vm.warp(block.timestamp + RELEASE_DELAY + 1 seconds);

        // Buyer trying to raise dispute after deadline -> should revert
        vm.prank(buyer);
        vm.expectRevert("Escrow: Deadline already passed");
        escrow.raiseDispute();
    }

    function testReentrancyReverts() public {
        // Give buyer more money to deploy another contract
        vm.deal(buyer, DEPOSIT_AMOUNT + 10 ether);

        // Setup attacker
        ReentrantAttacker attacker = new ReentrantAttacker();
        
        // Let's create a new escrow with the attacker as the seller
        vm.prank(buyer);
        CrossBorderEscrow reentrantEscrow = new CrossBorderEscrow{value: DEPOSIT_AMOUNT}(
            buyer,
            address(attacker),
            arbitrator,
            address(0), // tokenAddress (address(0) for Native USDC)
            DEPOSIT_AMOUNT, // amount
            FEE_BPS,
            RELEASE_DELAY,
            ORDER_ID,
            METADATA_CID
        );

        // Configure attacker with correct escrow target and trigger
        attacker.setEscrow(payable(address(reentrantEscrow)));
        attacker.setCallAgain(true);

        // Warp past the deadline so claimAutoRelease is valid
        vm.warp(block.timestamp + RELEASE_DELAY + 1 seconds);

        // Re-entering claimAutoRelease during transfer should revert due to ReentrancyGuard on _releaseFunds.
        vm.expectRevert();
        reentrantEscrow.claimAutoRelease();
    }
}
