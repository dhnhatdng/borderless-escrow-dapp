'use client';

import React, { useState, useEffect } from 'react';
import { 
  useAccount, 
  useReadContract, 
  useReadContracts, 
  useWriteContract, 
  useWaitForTransactionReceipt, 
  useSwitchChain 
} from 'wagmi';
import { ConnectButton } from '@rainbow-me/rainbowkit';
import { 
  ShoppingBag, 
  ShieldAlert, 
  Clock, 
  Ship, 
  CheckCircle, 
  AlertTriangle, 
  Coins, 
  RefreshCw, 
  User, 
  Briefcase, 
  HelpCircle,
  ExternalLink,
  ChevronRight
} from 'lucide-react';
import { formatUSDC, parseUSDC, formatTokenAmount, parseTokenAmount } from '../utils/decimals';
import { FACTORY_ABI, ESCROW_ABI, FACTORY_ADDRESS } from '../contracts/escrow';
import { arcTestnet } from './providers';
import { isAddress, getAddress } from 'viem';

// Minimal ERC20 ABI for Approval flows
const ERC20_ABI = [
  {
    constant: false,
    inputs: [
      { name: "_spender", type: "address" },
      { name: "_value", type: "uint256" }
    ],
    name: "approve",
    outputs: [{ name: "", type: "bool" }],
    payable: false,
    stateMutability: "nonpayable",
    type: "function"
  },
  {
    constant: true,
    inputs: [
      { name: "_owner", type: "address" },
      { name: "_spender", type: "address" }
    ],
    name: "allowance",
    outputs: [{ name: "", type: "uint256" }],
    payable: false,
    stateMutability: "view",
    type: "function"
  }
] as const;

// Token configurations helper
function getTokenMeta(tokenAddr: string) {
  const cleanAddr = (tokenAddr || '').trim().toLowerCase();
  if (cleanAddr === '0xf0c4a4ce82a5746abaad9425360ab04fbba432bf') {
    return { symbol: 'cirBTC', decimals: 8 };
  } else if (cleanAddr === '0x89b50855aa3be2f677cd6303cec089b5f319d72a') {
    return { symbol: 'EURC', decimals: 6 };
  }
  return { symbol: 'USDC', decimals: 18 };
}

// Define the Order Status Enum matching the contract
enum OrderStatus {
  Created = 0,
  Paid = 1,
  Shipped = 2,
  Confirmed = 3,
  Disputed = 4,
  Released = 5,
  Refunded = 6,
}

// Map Status Enum to human-readable labels and colors
const STATUS_META = {
  [OrderStatus.Created]: { label: 'Created', color: 'bg-slate-500/20 text-slate-400 border-slate-500/30' },
  [OrderStatus.Paid]: { label: 'Paid - Awaiting Shipment', color: 'bg-blue-500/20 text-blue-400 border-blue-500/30' },
  [OrderStatus.Shipped]: { label: 'Shipped - In Transit', color: 'bg-purple-500/20 text-purple-400 border-purple-500/30' },
  [OrderStatus.Confirmed]: { label: 'Delivery Confirmed', color: 'bg-teal-500/20 text-teal-400 border-teal-500/30' },
  [OrderStatus.Disputed]: { label: 'Disputed - Under Review', color: 'bg-rose-500/20 text-rose-400 border-rose-500/30' },
  [OrderStatus.Released]: { label: 'Funds Released', color: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' },
  [OrderStatus.Refunded]: { label: 'Refunded', color: 'bg-amber-500/20 text-amber-400 border-amber-500/30' },
};

// Mock products database simulating a Web2 product catalog API
const MOCK_PRODUCTS_DATABASE = [
  {
    id: "prod-1",
    name: "Cross-Border Gaming Console & Controller Bundle",
    description: "Next-gen immersive feedback gaming system. Direct worldwide shipping with secure smart-contract buyer protection.",
    price: "10.0",
    image: "https://images.unsplash.com/photo-1606813907291-d86efa9b94db?auto=format&fit=crop&q=80&w=400",
    sellerAddress: "0x25068434771587dCE39aC739f50e854D20d86E9b", // Mock Seller A
    tokenAddress: "0x0000000000000000000000000000000000000000" as `0x${string}`, // Native USDC (18 decimals)
    tokenSymbol: "USDC",
    tokenDecimals: 18,
  },
  {
    id: "prod-2",
    name: "Premium Mechanical Keyboard (Cherry MX Blue)",
    description: "Aluminum frame, hot-swappable tactile mechanical keyboard. Perfect for developers and gaming enthusiasts.",
    price: "5.0",
    image: "https://images.unsplash.com/photo-1618384887929-16ec33fab9ef?auto=format&fit=crop&q=80&w=400",
    sellerAddress: "0x39aC739f50e854D20d86E9b25068434771587dC", // Mock Seller B
    tokenAddress: "0x89B50855Aa3bE2F677cD6303Cec089B5F319D72a" as `0x${string}`, // EURC (6 decimals)
    tokenSymbol: "EURC",
    tokenDecimals: 6,
  },
  {
    id: "prod-3",
    name: "Noise-Cancelling Wireless Headphones",
    description: "Active noise cancellation with 40-hour battery life. Immersive sound quality for international travelers.",
    price: "0.001", // cirBTC (8 decimals)
    image: "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&q=80&w=400",
    sellerAddress: "0xE6f98E4B17961A6FdC89871525068434771587dC", // Mock Seller C
    tokenAddress: "0xf0C4a4CE82A5746AbAAd9425360Ab04fbBA432BF" as `0x${string}`, // cirBTC (8 decimals)
    tokenSymbol: "cirBTC",
    tokenDecimals: 8,
  }
];

const BUY_PRODUCT = MOCK_PRODUCTS_DATABASE[0];

export default function Home() {
  const { address, isConnected, chainId } = useAccount();
  const { switchChain } = useSwitchChain();
  
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
    
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = event.reason || {};
      const message = reason.message || '';
      const stack = reason.stack || '';

      // Suppress browser extension rejections from crashing the Next.js dev overlay
      if (
        message.includes('not been authorized') ||
        message.includes('authorized') ||
        stack.includes('chrome-extension')
      ) {
        event.preventDefault();
        console.warn('Suppressed chrome-extension unhandled rejection:', message);
      }
    };

    window.addEventListener('unhandledrejection', handleUnhandledRejection);
    return () => {
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
    };
  }, []);
  
  // Navigation state: 'checkout' | 'buyer' | 'seller' | 'arbitrator'
  const [activeTab, setActiveTab] = useState<'checkout' | 'buyer' | 'seller' | 'arbitrator'>('checkout');
  
  // Simulated Web2 Catalog selection state
  const [selectedProductId, setSelectedProductId] = useState(MOCK_PRODUCTS_DATABASE[0].id);

  // Form input states for creating escrow
  const [customPrice, setCustomPrice] = useState(BUY_PRODUCT.price);
  const [sellerInput, setSellerInput] = useState(BUY_PRODUCT.sellerAddress);
  const [arbitratorInput, setArbitratorInput] = useState('');
  const [releaseDelay, setReleaseDelay] = useState('600'); // Default 10 minutes (600s) for easier testing

  const selectedProduct = MOCK_PRODUCTS_DATABASE.find(p => p.id === selectedProductId) || MOCK_PRODUCTS_DATABASE[0];

  // Sync price and seller wallet when product switches in Web2 catalog
  useEffect(() => {
    const prod = MOCK_PRODUCTS_DATABASE.find(p => p.id === selectedProductId);
    if (prod) {
      setCustomPrice(prod.price);
      setSellerInput(prod.sellerAddress);
    }
  }, [selectedProductId]);

  // ERC-20 Allowance read hook
  const neededAmount = parseTokenAmount(customPrice, selectedProduct.tokenDecimals);

  const { data: allowanceData, refetch: refetchAllowance } = useReadContract({
    address: selectedProduct.tokenAddress !== '0x0000000000000000000000000000000000000000' 
      ? selectedProduct.tokenAddress 
      : undefined,
    abi: ERC20_ABI,
    functionName: 'allowance',
    args: address ? [address, FACTORY_ADDRESS] : undefined,
    query: { 
      enabled: !!address && selectedProduct.tokenAddress !== '0x0000000000000000000000000000000000000000' 
    }
  });

  const hasAllowance = selectedProduct.tokenAddress === '0x0000000000000000000000000000000000000000' 
    || (allowanceData !== undefined && allowanceData >= neededAmount);

  // ERC-20 token approval hook
  const { 
    writeContract: writeApprove, 
    data: approveTxHash, 
    error: approveError, 
    isPending: isApprovePending 
  } = useWriteContract();

  const { isSuccess: isApproveSuccess } = useWaitForTransactionReceipt({
    hash: approveTxHash,
  });

  const handleApprove = async () => {
    if (!selectedProduct.tokenAddress || selectedProduct.tokenAddress === '0x0000000000000000000000000000000000000000') return;
    try {
      writeApprove({
        address: selectedProduct.tokenAddress,
        abi: ERC20_ABI,
        functionName: 'approve',
        args: [FACTORY_ADDRESS, neededAmount],
      });
    } catch (err: any) {
      console.error(err);
      setNotification({ message: `Approval signature rejected: ${err.message}`, type: 'error' });
    }
  };

  useEffect(() => {
    if (isApproveSuccess) {
      setNotification({ message: 'Token approved successfully!', type: 'success' });
      refetchAllowance();
    }
  }, [isApproveSuccess]);

  useEffect(() => {
    if (approveError) {
      setNotification({ message: `Approval Failed: ${approveError.message.slice(0, 80)}`, type: 'error' });
    }
  }, [approveError]);

  // System notification banner
  const [notification, setNotification] = useState<{ message: string; type: 'success' | 'error' | 'info' } | null>(null);

  // Auto fill arbitrator address if wallet connected
  useEffect(() => {
    if (address) {
      if (!arbitratorInput) setArbitratorInput(address); // Set connected user as arbitrator for easy testing
    }
  }, [address]);

  // Clean notifications automatically
  useEffect(() => {
    if (notification) {
      const timer = setTimeout(() => setNotification(null), 8000);
      return () => clearTimeout(timer);
    }
  }, [notification]);

  // Network check
  const isCorrectNetwork = isConnected && chainId === arcTestnet.id;

  // WAGMI write hook for deploying escrow (factory.createEscrow)
  const { 
    writeContract: createEscrowWrite, 
    data: createTxHash, 
    error: createError, 
    isPending: isCreatePending 
  } = useWriteContract();

  const { isSuccess: isCreateSuccess } = useWaitForTransactionReceipt({
    hash: createTxHash,
  });

  // Track create transaction states
  useEffect(() => {
    if (createError) {
      setNotification({ message: `Deployment Failed: ${createError.message.slice(0, 80)}`, type: 'error' });
    }
  }, [createError]);

  useEffect(() => {
    if (isCreateSuccess) {
      setNotification({ message: `Escrow Deployed & Funded successfully! Hash: ${createTxHash?.slice(0, 10)}...`, type: 'success' });
      // Clear forms or redirect
      setActiveTab('buyer');
    }
  }, [isCreateSuccess, createTxHash]);

  // Fetch all escrow addresses from Factory
  const { data: allEscrowsData, refetch: refetchAllEscrows } = useReadContract({
    address: FACTORY_ADDRESS,
    abi: FACTORY_ABI,
    functionName: 'getAllEscrows',
  });

  const { data: buyerEscrowsData, refetch: refetchBuyerEscrows } = useReadContract({
    address: FACTORY_ADDRESS,
    abi: FACTORY_ABI,
    functionName: 'getBuyerEscrows',
    args: address ? [address] : undefined,
    query: { enabled: !!address }
  });

  const { data: sellerEscrowsData, refetch: refetchSellerEscrows } = useReadContract({
    address: FACTORY_ADDRESS,
    abi: FACTORY_ABI,
    functionName: 'getSellerEscrows',
    args: address ? [address] : undefined,
    query: { enabled: !!address }
  });

  // Refetch lists periodically or manually
  const triggerRefetch = () => {
    refetchAllEscrows();
    if (address) {
      refetchBuyerEscrows();
      refetchSellerEscrows();
    }
  };

  // Determine which escrow addresses to inspect depending on active tab
  let targetEscrowAddresses: `0x${string}`[] = [];
  if (activeTab === 'buyer' && buyerEscrowsData) {
    targetEscrowAddresses = [...buyerEscrowsData] as `0x${string}`[];
  } else if (activeTab === 'seller' && sellerEscrowsData) {
    targetEscrowAddresses = [...sellerEscrowsData] as `0x${string}`[];
  } else if (activeTab === 'arbitrator' && allEscrowsData) {
    // Show all escrows for administrative view
    targetEscrowAddresses = [...allEscrowsData] as `0x${string}`[];
  }

  // Construct batch read contracts to query details of all target escrows
  const detailsContracts = targetEscrowAddresses.map(escrowAddr => ({
    address: escrowAddr,
    abi: ESCROW_ABI,
    functionName: 'getOrderDetails' as const,
  }));

  const { data: batchDetails, isPending: isBatchReading, refetch: refetchBatch } = useReadContracts({
    contracts: targetEscrowAddresses.length > 0 
      ? detailsContracts 
      : [{ address: '0x0000000000000000000000000000000000000000' as `0x${string}`, abi: ESCROW_ABI, functionName: 'getOrderDetails' as const }],
    query: { enabled: targetEscrowAddresses.length > 0 }
  });

  // Format the raw batchDetails into clean objects mapping from their deployed addresses
  interface EscrowOrder {
    contractAddress: `0x${string}`;
    buyer: string;
    seller: string;
    arbitrator: string;
    tokenAddress: string;
    amount: bigint;
    platformFeeBps: bigint;
    status: OrderStatus;
    createdAt: bigint;
    autoReleaseDeadline: bigint;
    orderId: string;
    metadata: string;
  }

  const loadedOrders: EscrowOrder[] = [];
  if (batchDetails && batchDetails.length === targetEscrowAddresses.length) {
    batchDetails.forEach((res, idx) => {
      if (res.status === 'success' && Array.isArray(res.result)) {
        const r = res.result;
        loadedOrders.push({
          contractAddress: targetEscrowAddresses[idx],
          buyer: r[0] as string,
          seller: r[1] as string,
          arbitrator: r[2] as string,
          tokenAddress: r[3] as string,
          amount: r[4] as bigint,
          platformFeeBps: r[5] as bigint,
          status: r[6] as OrderStatus,
          createdAt: r[7] as bigint,
          autoReleaseDeadline: r[8] as bigint,
          orderId: r[9] as string,
          metadata: r[10] as string,
        });
      }
    });
  }

  // Handle deploying a new Escrow contract through the factory
  const handleDeployEscrow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConnected) {
      setNotification({ message: 'Please connect your wallet first', type: 'info' });
      return;
    }
    if (!isCorrectNetwork) {
      setNotification({ message: 'Please switch your wallet network to Arc Testnet', type: 'error' });
      return;
    }

    try {
      const parsedAmount = parseTokenAmount(customPrice, selectedProduct.tokenDecimals);
      const delaySeconds = BigInt(releaseDelay);

      if (parsedAmount <= 0n) {
        setNotification({ message: 'Amount must be greater than 0', type: 'error' });
        return;
      }
      
      const cleanSellerInput = sellerInput.trim().toLowerCase();
      const cleanArbitratorInput = arbitratorInput.trim().toLowerCase();

      if (!isAddress(cleanSellerInput)) {
        setNotification({ message: 'Invalid seller wallet address format', type: 'error' });
        return;
      }
      if (!isAddress(cleanArbitratorInput)) {
        setNotification({ message: 'Invalid arbitrator address format', type: 'error' });
        return;
      }

      const sellerAddress = getAddress(cleanSellerInput);
      const arbitratorAddress = getAddress(cleanArbitratorInput);

      // Generate dynamic mock Order ID
      const orderId = `ARC-ORDER-${Math.floor(100000 + Math.random() * 900000)}`;

      createEscrowWrite({
        address: FACTORY_ADDRESS,
        abi: FACTORY_ABI,
        functionName: 'createEscrow',
        args: [
          sellerAddress,
          arbitratorAddress,
          selectedProduct.tokenAddress,
          parsedAmount,
          150n, // Fixed 1.5% platform fee
          delaySeconds,
          orderId,
          `Product Purchase: ${selectedProduct.name}`
        ],
        value: selectedProduct.tokenAddress === '0x0000000000000000000000000000000000000000' 
          ? parsedAmount 
          : 0n,
      });

    } catch (err: any) {
      console.error(err);
      setNotification({ message: `Submission failed: ${err.message}`, type: 'error' });
    }
  };

  // Helper component to display timer or status for auto release
  const AutoReleaseTimer = ({ deadline }: { deadline: bigint }) => {
    const [timeLeft, setTimeLeft] = useState<number>(0);

    useEffect(() => {
      const updateTime = () => {
        const now = Math.floor(Date.now() / 1000);
        const diff = Number(deadline) - now;
        setTimeLeft(diff > 0 ? diff : 0);
      };
      
      updateTime();
      const interval = setInterval(updateTime, 1000);
      return () => clearInterval(interval);
    }, [deadline]);

    if (timeLeft <= 0) {
      return (
        <span className="flex items-center text-emerald-400 text-xs font-semibold gap-1">
          <CheckCircle className="w-3.5 h-3.5" /> Auto-release eligible!
        </span>
      );
    }

    const minutes = Math.floor(timeLeft / 60);
    const seconds = timeLeft % 60;
    return (
      <span className="flex items-center text-amber-400 text-xs font-semibold gap-1">
        <Clock className="w-3.5 h-3.5 animate-pulse" /> Release in: {minutes}m {seconds}s
      </span>
    );
  };

  // Escrow Action Handler (Calls writeContract directly on specific Escrow instances)
  const { writeContract: writeEscrowAction, data: actionTxHash, error: actionError } = useWriteContract();
  const { isSuccess: isActionSuccess, isPending: isActionPending } = useWaitForTransactionReceipt({
    hash: actionTxHash,
  });

  useEffect(() => {
    if (actionError) {
      setNotification({ message: `Transaction Failed: ${actionError.message.slice(0, 80)}`, type: 'error' });
    }
  }, [actionError]);

  useEffect(() => {
    if (isActionSuccess) {
      setNotification({ message: `Transaction verified successfully! Hash: ${actionTxHash?.slice(0, 10)}...`, type: 'success' });
      triggerRefetch();
      refetchBatch();
    }
  }, [isActionSuccess, actionTxHash]);

  const executeEscrowAction = (
    escrowAddr: `0x${string}`,
    functionName: 'markShipped' | 'confirmDelivery' | 'raiseDispute' | 'claimAutoRelease'
  ) => {
    if (!isCorrectNetwork) {
      setNotification({ message: 'Switch to Arc Testnet to submit transactions', type: 'error' });
      return;
    }
    
    writeEscrowAction({
      address: escrowAddr,
      abi: ESCROW_ABI,
      functionName,
    });
  };

  const executeArbitration = (
    escrowAddr: `0x${string}`,
    releaseToSeller: boolean
  ) => {
    if (!isCorrectNetwork) {
      setNotification({ message: 'Switch to Arc Testnet to submit transactions', type: 'error' });
      return;
    }

    writeEscrowAction({
      address: escrowAddr,
      abi: ESCROW_ABI,
      functionName: 'resolveDispute',
      args: [releaseToSeller],
    });
  };

  if (!mounted) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center min-h-[60vh]">
        <RefreshCw className="w-8 h-8 text-emerald-500 animate-spin" />
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col pb-12">
      {/* Top Banner Alert if incorrect network */}
      {isConnected && !isCorrectNetwork && (
        <div className="bg-gradient-to-r from-red-950 via-rose-900 to-amber-900 border-b border-rose-800 text-rose-100 px-4 py-2.5 text-center text-sm font-medium flex items-center justify-center gap-3 animate-slide-in">
          <ShieldAlert className="w-4 h-4 text-rose-300" />
          <span>You are connected to an unsupported network. This dApp runs on <strong>Arc Testnet (USDC native gas)</strong>.</span>
          <button 
            onClick={() => switchChain?.({ chainId: arcTestnet.id })}
            className="px-3 py-1 bg-rose-600 hover:bg-rose-500 active:scale-95 transition-all text-xs rounded-full font-bold border border-rose-400 shadow-md shadow-rose-900/30"
          >
            Switch to Arc Testnet
          </button>
        </div>
      )}

      {/* Floating System Notifications */}
      {notification && (
        <div className="fixed top-6 right-6 z-50 max-w-sm rounded-xl border p-4 shadow-xl backdrop-blur-lg animate-fade-in flex gap-3
          ${notification.type === 'success' ? 'bg-emerald-950/90 text-emerald-200 border-emerald-800' : ''}
          ${notification.type === 'error' ? 'bg-rose-950/90 text-rose-200 border-rose-800' : ''}
          ${notification.type === 'info' ? 'bg-slate-900/90 text-slate-200 border-slate-700' : ''}
        ">
          <div>
            {notification.type === 'success' && <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0" />}
            {notification.type === 'error' && <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />}
            {notification.type === 'info' && <HelpCircle className="w-5 h-5 text-slate-400 shrink-0" />}
          </div>
          <div className="text-xs font-medium leading-relaxed">{notification.message}</div>
        </div>
      )}

      {/* Header Bar */}
      <header className="sticky top-0 z-30 bg-slate-950/80 backdrop-blur-md border-b border-slate-900 py-4 px-6 md:px-12 flex flex-col md:flex-row gap-4 items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-400 flex items-center justify-center shadow-lg shadow-emerald-500/20">
            <Coins className="w-5 h-5 text-slate-950" />
          </div>
          <div>
            <h1 className="font-extrabold text-lg tracking-tight text-white flex items-center gap-1.5">
              Arc Escrow <span className="text-[10px] bg-slate-800 text-slate-400 py-0.5 px-2 rounded-full border border-slate-700 font-semibold uppercase">Testnet</span>
            </h1>
            <p className="text-[10px] text-slate-500 font-medium">Cross-Border Automated E-Commerce Escrow</p>
          </div>
        </div>

        {/* Tab switchers */}
        <nav className="flex bg-slate-900/80 p-1 rounded-xl border border-slate-800 text-sm">
          <button 
            onClick={() => setActiveTab('checkout')}
            className={`px-4 py-1.5 rounded-lg font-semibold transition-all ${activeTab === 'checkout' ? 'bg-emerald-600 text-white shadow-md' : 'text-slate-400 hover:text-slate-200'}`}
          >
            Checkout
          </button>
          <button 
            onClick={() => setActiveTab('buyer')}
            className={`px-4 py-1.5 rounded-lg font-semibold transition-all ${activeTab === 'buyer' ? 'bg-emerald-600 text-white shadow-md' : 'text-slate-400 hover:text-slate-200'}`}
          >
            Buyer Portal
          </button>
          <button 
            onClick={() => setActiveTab('seller')}
            className={`px-4 py-1.5 rounded-lg font-semibold transition-all ${activeTab === 'seller' ? 'bg-emerald-600 text-white shadow-md' : 'text-slate-400 hover:text-slate-200'}`}
          >
            Seller Dashboard
          </button>
          <button 
            onClick={() => setActiveTab('arbitrator')}
            className={`px-4 py-1.5 rounded-lg font-semibold transition-all ${activeTab === 'arbitrator' ? 'bg-emerald-600 text-white shadow-md' : 'text-slate-400 hover:text-slate-200'}`}
          >
            Arbitrator Panel
          </button>
        </nav>

        <div className="flex items-center gap-2">
          <ConnectButton showBalance={false} chainStatus="none" accountStatus="avatar" />
          <button 
            onClick={triggerRefetch}
            title="Refetch Onchain Data"
            className="p-2 bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-200 active:scale-95 transition-all rounded-lg"
          >
            <RefreshCw className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Grid Wrapper */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-6 md:px-12 mt-8">
        {/* CHECKOUT TAB */}
        {activeTab === 'checkout' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start animate-fade-in">
            {/* Left Col: Web2 Store Catalog & Escrow Preview */}
            <div className="lg:col-span-7 space-y-6">
              {/* Section 1: Store Product Catalog (Simulated Web2 DB) */}
              <div className="bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-900 p-6 shadow-2xl">
                <div className="flex items-center justify-between mb-4 border-b border-slate-800 pb-3">
                  <div>
                    <h3 className="text-sm font-extrabold text-white flex items-center gap-1.5">
                      <ShoppingBag className="w-4 h-4 text-emerald-400" />
                      Web2 Product Catalog <span className="text-[9px] bg-blue-500/20 text-blue-400 py-0.5 px-2 rounded-md font-bold uppercase">Simulated DB</span>
                    </h3>
                    <p className="text-[10px] text-slate-500 mt-0.5">Select a product to fetch its details, price, and Seller wallet address</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {MOCK_PRODUCTS_DATABASE.map((prod) => {
                    const isSelected = selectedProductId === prod.id;
                    return (
                      <button
                        key={prod.id}
                        type="button"
                        onClick={() => setSelectedProductId(prod.id)}
                        className={`flex flex-col text-left p-3 rounded-xl border transition-all active:scale-98 relative overflow-hidden ${
                          isSelected 
                            ? 'bg-slate-950 border-emerald-500 shadow-md shadow-emerald-500/10' 
                            : 'bg-slate-950/40 border-slate-900 hover:border-slate-800'
                        }`}
                      >
                        <div className="h-20 w-full rounded-lg overflow-hidden mb-2">
                          <img 
                            src={prod.image} 
                            alt={prod.name} 
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <h4 className="text-[11px] font-bold text-white truncate w-full">{prod.name}</h4>
                        <div className="flex items-center justify-between mt-1 w-full">
                          <span className="text-[9px] font-bold text-slate-500">{prod.sellerAddress.slice(0, 4)}...{prod.sellerAddress.slice(-4)}</span>
                          <span className="text-[11px] font-black text-emerald-400">{prod.price} {prod.tokenSymbol}</span>
                        </div>
                        {isSelected && (
                          <div className="absolute top-2 right-2 bg-emerald-500 text-slate-950 p-0.5 rounded-full">
                            <CheckCircle className="w-3 h-3 text-slate-950" />
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Section 2: Live Escrow Preview (Smart Contract Metadata) */}
              <div className="bg-slate-900/40 rounded-2xl border border-slate-900 overflow-hidden shadow-2xl">
                <div className="relative h-48 w-full overflow-hidden">
                  <img 
                    src={selectedProduct.image} 
                    alt={selectedProduct.name}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1606813907291-d86efa9b94db?auto=format&fit=crop&q=80&w=400';
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-transparent"></div>
                  <div className="absolute bottom-4 left-5 right-5">
                    <span className="bg-emerald-500/20 border border-emerald-500/40 text-emerald-400 text-[10px] font-bold uppercase tracking-wider py-0.5 px-2 rounded-full">
                      Product Preview
                    </span>
                    <h2 className="text-md md:text-lg font-black mt-1.5 text-white truncate">{selectedProduct.name}</h2>
                  </div>
                </div>
                <div className="p-5">
                  <p className="text-slate-400 text-xs leading-relaxed mb-4 min-h-[40px] line-clamp-2">{selectedProduct.description}</p>
                  <div className="grid grid-cols-3 gap-4 border-t border-slate-950 pt-4 text-center">
                    <div>
                      <div className="text-[9px] text-slate-500 font-bold uppercase">Token Decimals</div>
                      <div className="text-xs font-semibold text-slate-300 mt-0.5">{selectedProduct.tokenDecimals} ({selectedProduct.tokenSymbol})</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-500 font-bold uppercase">Platform Fee</div>
                      <div className="text-xs font-semibold text-slate-300 mt-0.5">1.50%</div>
                    </div>
                    <div>
                      <div className="text-[9px] text-slate-500 font-bold uppercase">Gas Currency</div>
                      <div className="text-xs font-semibold text-slate-300 mt-0.5">Native USDC</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right Col: Pay / Create Escrow Form */}
            <div className="lg:col-span-5 bg-slate-900/60 backdrop-blur-md rounded-2xl border border-slate-900 p-6 md:p-8 shadow-2xl">
              <div className="flex items-center gap-2 mb-6">
                <ShoppingBag className="w-5 h-5 text-emerald-400" />
                <h3 className="text-lg font-extrabold text-white">Escrow Payment Configuration</h3>
              </div>

              <form onSubmit={handleDeployEscrow} className="space-y-4">

                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Price ({selectedProduct.tokenSymbol})</label>
                  <div className="relative">
                    <input 
                      type="number" 
                      step="0.00000001"
                      value={customPrice} 
                      onChange={(e) => setCustomPrice(e.target.value)}
                      className="w-full bg-slate-950/80 border border-slate-800 rounded-xl py-3 pl-4 pr-16 text-white text-sm focus:outline-none focus:border-emerald-500 transition-colors font-semibold"
                      required
                    />
                    <div className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-black text-slate-500">{selectedProduct.tokenSymbol}</div>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Seller Wallet Address</label>
                  <input 
                    type="text" 
                    value={sellerInput} 
                    onChange={(e) => setSellerInput(e.target.value)}
                    placeholder="0x..."
                    className="w-full bg-slate-950/80 border border-slate-800 rounded-xl py-3 px-4 text-white text-xs font-mono focus:outline-none focus:border-emerald-500 transition-colors"
                    required
                  />
                  <p className="text-[10px] text-slate-500 mt-1.5">Where funds will release upon delivery confirmation.</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Arbitrator (Platform Admin)</label>
                  <input 
                    type="text" 
                    value={arbitratorInput} 
                    onChange={(e) => setArbitratorInput(e.target.value)}
                    placeholder="0x..."
                    className="w-full bg-slate-950/80 border border-slate-800 rounded-xl py-3 px-4 text-white text-xs font-mono focus:outline-none focus:border-emerald-500 transition-colors"
                    required
                  />
                  <p className="text-[10px] text-slate-500 mt-1.5">Third-party addressing disputes. (Defaults to your connected address for testing ease).</p>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Auto-Release Delay Duration</label>
                  <select 
                    value={releaseDelay} 
                    onChange={(e) => setReleaseDelay(e.target.value)}
                    className="w-full bg-slate-950/80 border border-slate-800 rounded-xl py-3 px-4 text-white text-sm focus:outline-none focus:border-emerald-500 transition-colors font-medium"
                  >
                    <option value="120">2 Minutes (Demo Test)</option>
                    <option value="600">10 Minutes (Demo Test)</option>
                    <option value="86400">1 Day</option>
                    <option value="604800">7 Days</option>
                  </select>
                  <p className="text-[10px] text-slate-500 mt-1.5">Seller is eligible to auto-release funds once this period ends if no disputes arise.</p>
                </div>

                {/* Pay Button / Approve Button logic */}
                {!hasAllowance ? (
                  <button 
                    type="button"
                    onClick={handleApprove}
                    disabled={isApprovePending}
                    className="w-full mt-2 py-3.5 bg-gradient-to-r from-amber-600 to-yellow-500 hover:from-amber-500 hover:to-yellow-400 text-slate-950 text-sm font-black rounded-xl active:scale-98 transition-all disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-amber-500/10"
                  >
                    {isApprovePending ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" /> Approving {selectedProduct.tokenSymbol}...
                      </>
                    ) : (
                      <>
                        Approve {selectedProduct.tokenSymbol} for Escrow
                      </>
                    )}
                  </button>
                ) : (
                  <button 
                    type="submit"
                    disabled={isCreatePending}
                    className="w-full mt-2 py-3.5 bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-slate-950 text-sm font-black rounded-xl active:scale-98 transition-all disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/10"
                  >
                    {isCreatePending ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" /> Sending Deposit Tx...
                      </>
                    ) : (
                      <>
                        Pay {customPrice} {selectedProduct.tokenSymbol} into Escrow
                      </>
                    )}
                  </button>
                )}
              </form>
              
              {/* Onboarding Instructions */}
              <div className="mt-6 p-4 rounded-xl bg-slate-950/50 border border-slate-900 text-left">
                <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Testing Onboard:</h4>
                <p className="text-[10px] text-slate-500 leading-relaxed">
                  Arc Testnet uses native USDC. Grab gas tokens at the official Circle Faucet:{' '}
                  <a href="https://faucet.circle.com/" target="_blank" rel="noopener noreferrer" className="text-emerald-400 hover:underline inline-flex items-center gap-0.5">
                    faucet.circle.com <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ORDER DASHBOARDS (BUYER, SELLER, ARBITRATOR) */}
        {activeTab !== 'checkout' && (
          <div className="space-y-6 animate-fade-in">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-black text-white capitalize">{activeTab} Dashboard</h2>
                <p className="text-xs text-slate-500">
                  {activeTab === 'buyer' && "Track your cross-border escrow orders, confirm receipt, or initiate disputes."}
                  {activeTab === 'seller' && "Monitor orders waiting to be shipped, mark them in transit, and claim timed auto-releases."}
                  {activeTab === 'arbitrator' && "Review disputed orders and arbitrate by releasing funds or issuing buyer refunds."}
                </p>
              </div>
              <div className="text-xs font-semibold text-emerald-400 bg-emerald-500/10 py-1 px-3 rounded-full border border-emerald-500/20">
                Connected: {address ? `${address.slice(0, 6)}...${address.slice(-4)}` : 'No wallet'}
              </div>
            </div>

            {/* Loading indicators */}
            {!isConnected ? (
              <div className="py-20 text-center bg-slate-900/20 border border-slate-900 rounded-2xl">
                <User className="w-12 h-12 text-slate-700 mx-auto mb-4" />
                <h3 className="font-extrabold text-slate-400">Wallet Connection Required</h3>
                <p className="text-xs text-slate-600 mt-1">Please connect your MetaMask wallet to inspect transaction panels.</p>
              </div>
            ) : isBatchReading && targetEscrowAddresses.length > 0 ? (
              <div className="py-20 text-center">
                <RefreshCw className="w-8 h-8 text-emerald-500 animate-spin mx-auto mb-4" />
                <p className="text-xs text-slate-500">Reading escrow registers on Arc Blockchain...</p>
              </div>
            ) : loadedOrders.length === 0 ? (
              <div className="py-20 text-center bg-slate-900/20 border border-slate-900 rounded-2xl">
                <ShoppingBag className="w-12 h-12 text-slate-700 mx-auto mb-4" />
                <h3 className="font-extrabold text-slate-400">No Orders Registered</h3>
                <p className="text-xs text-slate-600 mt-1">You do not have any registered transactions under this role yet.</p>
                {activeTab === 'buyer' && (
                  <button 
                    onClick={() => setActiveTab('checkout')}
                    className="mt-4 px-4 py-2 bg-slate-900 border border-slate-800 hover:border-slate-700 text-xs font-bold text-slate-300 rounded-lg active:scale-95 transition-all"
                  >
                    Go to Checkout
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {loadedOrders.map((order) => {
                  const isDisputed = order.status === OrderStatus.Disputed;
                  const isFinalized = order.status === OrderStatus.Released || order.status === OrderStatus.Refunded;
                  const isCountdownActive = order.status === OrderStatus.Paid || order.status === OrderStatus.Shipped;
                  const canAutoRelease = isCountdownActive && (Math.floor(Date.now() / 1000) >= Number(order.autoReleaseDeadline));

                  return (
                    <div 
                      key={order.contractAddress}
                      className="bg-slate-900/40 rounded-2xl border border-slate-900 p-6 flex flex-col justify-between hover:border-slate-800/80 transition-all shadow-xl hover:shadow-2xl"
                    >
                      <div>
                        {/* Order Identity & Status */}
                        <div className="flex items-center justify-between mb-4">
                          <span className="text-xs font-black text-slate-300 font-mono tracking-tight">{order.orderId}</span>
                          <span className={`text-[10px] font-extrabold px-2.5 py-1 rounded-md border uppercase tracking-wider ${STATUS_META[order.status].color}`}>
                            {STATUS_META[order.status].label}
                          </span>
                        </div>

                        {/* Amount display */}
                        {(() => {
                          const tokenMeta = getTokenMeta(order.tokenAddress);
                          const formattedAmount = formatTokenAmount(order.amount, tokenMeta.decimals, tokenMeta.symbol === 'cirBTC' ? 6 : 4);
                          return (
                            <div className="mb-4 bg-slate-950/60 p-4 rounded-xl border border-slate-900/80 flex items-center justify-between">
                              <div>
                                <span className="text-[10px] text-slate-500 font-bold uppercase">Locked Amount</span>
                                <div className="text-xl font-black text-white mt-0.5">
                                  {formattedAmount} <span className="text-xs font-bold text-emerald-400">{tokenMeta.symbol}</span>
                                </div>
                              </div>
                              {isCountdownActive && (
                                <div className="text-right">
                                  <span className="text-[10px] text-slate-500 font-bold uppercase">Auto-Release Countdown</span>
                                  <div className="mt-1"><AutoReleaseTimer deadline={order.autoReleaseDeadline} /></div>
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* Contract Details list */}
                        <div className="space-y-2 text-xs mb-6 border-b border-slate-900/80 pb-4">
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-medium">Contract Address:</span>
                            <a 
                              href={`https://testnet.arcscan.app/address/${order.contractAddress}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-mono text-[10px] text-emerald-400 hover:underline flex items-center gap-0.5"
                            >
                              {order.contractAddress.slice(0, 6)}...{order.contractAddress.slice(-4)} <ExternalLink className="w-2.5 h-2.5 text-slate-500" />
                            </a>
                          </div>
                          {order.tokenAddress !== '0x0000000000000000000000000000000000000000' && (
                            <div className="flex items-center justify-between">
                              <span className="text-slate-500 font-medium">Payment Token:</span>
                              <a 
                                href={`https://testnet.arcscan.app/address/${order.tokenAddress}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-mono text-[10px] text-emerald-400 hover:underline flex items-center gap-0.5"
                              >
                                {getTokenMeta(order.tokenAddress).symbol} ({order.tokenAddress.slice(0, 6)}...{order.tokenAddress.slice(-4)}) <ExternalLink className="w-2.5 h-2.5 text-slate-500" />
                              </a>
                            </div>
                          )}
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-medium">Buyer:</span>
                            <span className="font-mono text-[10px] text-slate-400">{order.buyer.slice(0, 6)}...{order.buyer.slice(-4)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-medium">Seller:</span>
                            <span className="font-mono text-[10px] text-slate-400">{order.seller.slice(0, 6)}...{order.seller.slice(-4)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-medium">Arbitrator:</span>
                            <span className="font-mono text-[10px] text-slate-400">{order.arbitrator.slice(0, 6)}...{order.arbitrator.slice(-4)}</span>
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-slate-500 font-medium">Metadata Ref:</span>
                            <span className="text-slate-400 max-w-[180px] truncate">{order.metadata}</span>
                          </div>
                        </div>
                      </div>

                      {/* Interactive Buttons depending on Role View */}
                      <div className="mt-auto">
                        {/* BUYER PANEL ACTIONS */}
                        {activeTab === 'buyer' && (
                          <div className="space-y-2">
                            {!isFinalized && !isDisputed ? (
                              <div className="grid grid-cols-2 gap-3">
                                <button 
                                  onClick={() => executeEscrowAction(order.contractAddress, 'confirmDelivery')}
                                  className="py-2.5 bg-emerald-600 hover:bg-emerald-500 text-slate-950 text-xs font-black rounded-lg active:scale-95 transition-all flex items-center justify-center gap-1.5"
                                >
                                  <CheckCircle className="w-3.5 h-3.5" /> Confirm Delivery
                                </button>
                                <button 
                                  onClick={() => executeEscrowAction(order.contractAddress, 'raiseDispute')}
                                  className="py-2.5 bg-rose-600/20 hover:bg-rose-600/30 text-rose-300 hover:text-rose-200 border border-rose-800 text-xs font-extrabold rounded-lg active:scale-95 transition-all flex items-center justify-center gap-1.5"
                                >
                                  <ShieldAlert className="w-3.5 h-3.5" /> Open Dispute
                                </button>
                              </div>
                            ) : (
                              <div className="text-center py-2 bg-slate-950/50 rounded-xl border border-slate-900 text-slate-500 text-[10px] font-semibold uppercase tracking-wider">
                                Order Complete - No Action Required
                              </div>
                            )}
                          </div>
                        )}

                        {/* SELLER PANEL ACTIONS */}
                        {activeTab === 'seller' && (
                          <div className="space-y-2">
                            {order.status === OrderStatus.Paid && (
                              <button 
                                onClick={() => executeEscrowAction(order.contractAddress, 'markShipped')}
                                className="w-full py-2.5 bg-purple-600 hover:bg-purple-500 text-white text-xs font-black rounded-lg active:scale-95 transition-all flex items-center justify-center gap-1.5"
                              >
                                <Ship className="w-3.5 h-3.5" /> Mark as Shipped
                              </button>
                            )}

                            {isCountdownActive && (
                              <button 
                                onClick={() => executeEscrowAction(order.contractAddress, 'claimAutoRelease')}
                                disabled={!canAutoRelease}
                                className={`w-full py-2.5 text-xs font-black rounded-lg active:scale-95 transition-all flex items-center justify-center gap-1.5 
                                  ${canAutoRelease 
                                    ? 'bg-emerald-600 hover:bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/10' 
                                    : 'bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-800'
                                  }`}
                              >
                                <Clock className="w-3.5 h-3.5" /> Claim Auto-Release
                              </button>
                            )}

                            {isDisputed && (
                              <div className="text-center py-2.5 bg-rose-950/20 border border-rose-900/30 rounded-xl text-rose-400 text-[10px] font-semibold uppercase tracking-wider">
                                Arbitration Active - Awaiting Arbitrator Decision
                              </div>
                            )}

                            {isFinalized && (
                              <div className="text-center py-2 bg-slate-950/50 rounded-xl border border-slate-900 text-slate-500 text-[10px] font-semibold uppercase tracking-wider">
                                Transaction Finalized
                              </div>
                            )}
                          </div>
                        )}

                        {/* ARBITRATOR PANEL ACTIONS */}
                        {activeTab === 'arbitrator' && (
                          <div>
                            {isDisputed ? (
                              <div className="grid grid-cols-2 gap-3 bg-rose-950/10 p-3 rounded-xl border border-rose-900/20">
                                <button 
                                  onClick={() => executeArbitration(order.contractAddress, true)}
                                  className="py-2 bg-emerald-600 hover:bg-emerald-500 text-slate-950 text-xs font-black rounded-lg active:scale-95 transition-all"
                                >
                                  Release to Seller
                                </button>
                                <button 
                                  onClick={() => executeArbitration(order.contractAddress, false)}
                                  className="py-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-black rounded-lg active:scale-95 transition-all"
                                >
                                  Refund to Buyer
                                </button>
                              </div>
                            ) : (
                              <div className="text-center py-2 bg-slate-950/30 rounded-xl text-slate-600 text-[10px] font-bold uppercase tracking-wider">
                                {isFinalized ? 'Resolved' : 'No Dispute Active'}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
