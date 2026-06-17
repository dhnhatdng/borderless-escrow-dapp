# Arc Blockchain Cross-Border Escrow dApp

An automated e-commerce escrow payment dApp running on **Arc Blockchain Testnet** — a Circle-developed Layer-1 EVM-compatible network. The system locks native USDC payments in automated escrow contracts, releasing them to the merchant once delivery is confirmed by the buyer or after a time-delay limit (auto-release). Administrative arbitration resolves any active disputes.

---

## Technical Stack & Architectural Rules

### 1. The USDC Decimals Rule (Critical)
USDC operates differently on the Arc Blockchain network:
- **Native Gas / Value Transfers:** **18 Decimals** (wei equivalent) used via `msg.value`, payable transactions, and wallet balance tracking.
- **ERC-20 Interface:** **6 Decimals** (micro-USDC).
- **Rule:** This project uses **18 Decimals** native value transfers throughout the entire codebase (contract code, test cases, and the React UI frontend) to ensure consistency and prevent division/scaling errors.

### 2. Monorepo Structure
- `/contracts`: Foundry-based Solidity smart contract project.
- `/frontend`: Next.js web application using wagmi, viem, RainbowKit, and Tailwind CSS.
- `extract-abi.js`: Script to extract build ABIs from `/contracts` directly into `/frontend/src/contracts/escrow.ts`.

---

## Getting Started

### Prerequisites
- Node.js (v18+)
- git
- Metamask (configured for Arc Testnet)

---

## 1. Smart Contracts (`/contracts`)

The contracts are built and tested using **Foundry**. A precompiled version is stored in `/bin` for simplicity.

### Local Compilation & Testing
```bash
# Run compiler and run unit tests (reentrancy, disputes, auto-release)
./bin/forge test -v
```

### Deploying to Arc Testnet
1. Create a `contracts/.env` file from the example:
   ```bash
   cp contracts/.env.example contracts/.env
   ```
2. Open `contracts/.env` and replace `PRIVATE_KEY` with your private key (without `0x` prefix). Ensure this account has testnet USDC gas tokens from the [Circle Faucet](https://faucet.circle.com/).
3. Execute the deploy command:
   ```bash
   cd contracts
   ../bin/forge script script/Deploy.s.sol:DeployScript --rpc-url https://rpc.testnet.arc.network --broadcast
   ```
4. Copy the deployed `EscrowFactory` contract address from the console output and replace the `FACTORY_ADDRESS` value inside `frontend/src/contracts/escrow.ts`.

---

## 2. Web Frontend (`/frontend`)

The frontend is a premium single-page Web3 dashboard designed with a glassmorphism dark theme.

### Setting up the Environment
Ensure the ABIs are synchronized from the contract build output to the frontend folder:
```bash
# Run this from the root directory
node extract-abi.js
```

### Run Locally
```bash
cd frontend
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

### MetaMask Network Config (Arc Testnet)
- **Network Name:** Arc Testnet
- **New RPC URL:** `https://rpc.testnet.arc.network`
- **Chain ID:** `5042002`
- **Currency Symbol:** `USDC`
- **Block Explorer URL:** `https://testnet.arcscan.app`

---

## 3. Project Security Design
1. **Checks-Effects-Interactions:** The contracts modify status variables before transmitting native value transfers (`status = OrderStatus.Released` prior to calling `.call{value: amount}("")`).
2. **Reentrancy Protection:** All transfer points are explicitly guarded with OpenZeppelin's `ReentrancyGuard` and marked `nonReentrant`.
3. **Safe Transfers:** Employs low-level `.call` transfers to accommodate multi-sig wallets and contract accounts, preventing out-of-gas errors.
