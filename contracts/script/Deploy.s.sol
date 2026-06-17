// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script} from "forge-std/Script.sol";
import {EscrowFactory} from "../src/EscrowFactory.sol";

/**
 * @title DeployScript
 * @notice Script to deploy the EscrowFactory contract.
 */
contract DeployScript is Script {
    function run() external {
        // Retrieve private key from the environment variables
        uint256 deployerPrivateKey = vm.envUint("PRIVATE_KEY");
        
        // Start broadcasting transactions using the deployer private key
        vm.startBroadcast(deployerPrivateKey);
        
        EscrowFactory factory = new EscrowFactory();
        
        vm.stopBroadcast();
    }
}
