import React, { useState, useEffect, useCallback, useContext } from 'react';
import { ethers } from 'ethers';
import toast from 'react-hot-toast';
import './BurnPanel.css';

// Import sub-components
import BurnXENTab from './BurnXENTab';
import { xburnRequest } from './pendingBurn';
import BurnXBURNTab from './BurnXBURNTab';
import SwapBurnTab from './SwapBurnTab';
// import SwapTab from './SwapTab'; // REMOVED IMPORT
import { BurnPanelContext } from './BurnPanelContext';
import TabView from './TabView';
// eslint-disable-next-line no-unused-vars
import TermSelect from './TermSelect';
// eslint-disable-next-line no-unused-vars
import InputToken from './InputToken';

// eslint-disable-next-line no-unused-vars
import FireParticles from '../FireParticles';
import { Instructions } from '../Instructions';
import { InfoCards } from '../InfoCards';

// Import utility functions
import { 
  // Removed unused: formatDecimals, formatTokenAmount, parseInputValue, calculateDaysForMultiplier 
  safelyCompareWithBalance
} from '../../utils/tokenUtils';

// Import contract addresses and ABIs - REMOVED unused import
// import {
//   XENBURNER_ADDRESS 
// } from '../../constants/addresses';

// Import wallet context
import { useWallet } from '../../context/WalletContext';
import { describeTxFailure, sendChecked, waitForSuccess } from '../../utils/transactions';

// Update logo references to use public folder paths
// eslint-disable-next-line no-unused-vars
const xenLogo = '/xen.png';
// eslint-disable-next-line no-unused-vars
const xburnLogo = '/logo192.png';

// Add Uniswap constants
// const UNISWAP_ROUTER = UNISWAP_ROUTER_ADDRESS; // Keep if needed by Swap&Burn

// Create memoized components to prevent unnecessary re-renders
const MemoizedTabView = React.memo(TabView);
const MemoizedInstructions = React.memo(Instructions);
const MemoizedInfoCards = React.memo(InfoCards);
const MemoizedBurnXENTab = React.memo(BurnXENTab);
const MemoizedBurnXBURNTab = React.memo(BurnXBURNTab);
const MemoizedSwapBurnTab = React.memo(SwapBurnTab);

// Cache for progress data to reduce re-fetches, keyed by chain and contract
// because every chain accumulates XEN separately
const progressCache = new Map();
const PROGRESS_CACHE_EXPIRY = 30000; // 30 seconds
const EMPTY_PROGRESS = { percentage: 0, accumulated: '0', threshold: '0' };

/**
 * BurnPanel - Main component container for different burn/swap tabs
 */
const BurnPanel = () => {
  const { 
    account, 
    signer, 
    provider, 
    xenBalance, 
    xburnBalance, 
    xburnMinterContract, 
    fetchBalances, 
    getCurrentAddresses,
    selectedChainId
  } = useWallet();
  
  const { activeTab, setActiveTab } = useContext(BurnPanelContext);
  
  const isLoading = xburnRequest.usePending() === 'burn';
  const progressKey = xburnMinterContract ? `${selectedChainId}:${xburnMinterContract.address}` : null;
  const [progressState, setProgressState] = useState({ key: null, data: EMPTY_PROGRESS });
  // Progress loaded for another chain is never shown for this one
  const progress = progressState.key === progressKey ? progressState.data : EMPTY_PROGRESS;
  const [xburnAmount, setXburnAmount] = useState('');
  
  // Memoize this function to improve performance
  const fetchSwapBurnProgress = useCallback(async (forceRefresh = false) => { 
    // Check cache first
    const now = Date.now();
    const cached = progressCache.get(progressKey);
    if (!forceRefresh && cached && (now - cached.timestamp < PROGRESS_CACHE_EXPIRY)) {
      console.log("Using cached progress data");
      setProgressState({ key: progressKey, data: cached.data });
      return;
    }

    const currentAddresses = getCurrentAddresses();
    
    // Remove isLoadingContracts check here, rely on GlobalDataContext trigger
    if (!account || !xburnMinterContract || !currentAddresses || !currentAddresses.XBURN_MINTER_ADDRESS) {
        console.log("Fetch Swap Burn Progress: Skipped, dependencies not ready (account, contract, addresses).");
        return; 
    }

    // Keep address check
    if (xburnMinterContract.address.toLowerCase() !== currentAddresses.XBURN_MINTER_ADDRESS.toLowerCase()) {
        console.warn(`Fetch Swap Burn Progress: Contract address mismatch. Expected ${currentAddresses.XBURN_MINTER_ADDRESS}, got ${xburnMinterContract.address}`);
        return; 
    }

    console.log("Fetching Swap Burn Progress...");
    try {
      const progressRaw = await xburnMinterContract.getAccumulationProgress();
      const accumulated = ethers.utils.formatUnits(progressRaw.accumulated || '0', 18);
      const threshold = ethers.utils.formatUnits(progressRaw.threshold || '0', 18);
      const accumulatedNum = parseFloat(accumulated);
      const thresholdNum = parseFloat(threshold);
      let percentageFromContract = 0;
      if (progressRaw.percentage !== undefined && progressRaw.percentage.gt(0)) {
        try {
          percentageFromContract = progressRaw.percentage.toNumber() / 100;
        } catch (e) {
          console.warn("Could not parse percentage from contract, using calculated.", e);
          percentageFromContract = 0;
        } 
      } 
      const percentageToStore = percentageFromContract > 0 
          ? Math.min(100, percentageFromContract)
          : thresholdNum > 0 ? Math.min(100, (accumulatedNum / thresholdNum) * 100) : 0;
      const progressData = { 
          accumulated,
          threshold,
          percentage: percentageToStore
      };
      
      // Update the cache
      progressCache.set(progressKey, { data: progressData, timestamp: now });
      
      setProgressState({ key: progressKey, data: progressData }); 
      console.log("Swap Burn Progress fetched.");
    } catch (error) {
      console.error('Error fetching Swap Burn Progress:', error);
    }
  }, [account, xburnMinterContract, getCurrentAddresses, progressKey]);

  // Use a single effect to fetch progress data
  useEffect(() => {
    if (account && xburnMinterContract) {
      fetchSwapBurnProgress();
      
      // Set up interval with a longer delay for less frequent refreshes
      const intervalId = setInterval(() => fetchSwapBurnProgress(), 60000); // Check once per minute
      
      return () => clearInterval(intervalId);
    }
  }, [account, xburnMinterContract, fetchSwapBurnProgress]);

  // Helper function to validate chain consistency - memoized for performance
  const validateChainConsistency = useCallback(async () => {
    try {
      if (!provider) return false;
      
      const network = await provider.getNetwork();
      const providerChainId = network.chainId;
      
      // Check if we're on Sepolia testnet and show a friendly message
      if (providerChainId === 11155111) {
        console.log("Sepolia testnet detected - burn functionality not available");
        toast.error('Sepolia testnet is not supported for burning operations. Please switch to a supported network.');
        return false;
      }
      
      // Change to compare provider chain ID with selectedChainId instead
      if (providerChainId !== selectedChainId) {
        console.error(`Chain ID mismatch. Provider: ${providerChainId}, Selected: ${selectedChainId}`);
        toast.error('Network mismatch detected. Please refresh the page or switch networks in your wallet.');
        return false;
      }
      
      // Validate contract addresses
      const currentAddresses = getCurrentAddresses();
      if (!currentAddresses) {
        toast.error('Network configuration not found. Please switch to a supported network.');
        return false;
      }
      
      if (!xburnMinterContract) {
        toast.error('Contract not available. Please refresh or switch to a supported network.');
        return false;  
      }
      
      if (xburnMinterContract.address.toLowerCase() !== currentAddresses.XENBURNER_ADDRESS.toLowerCase()) {
        console.error(`Contract address mismatch. Expected: ${currentAddresses.XENBURNER_ADDRESS}, Got: ${xburnMinterContract?.address}`);
        toast.error('Contract configuration mismatch. Please refresh the page.');
        return false;
      }
      
      return true;
    } catch (error) {
      console.error("Failed to validate chain consistency:", error);
      toast.error('Network validation failed. Please refresh and try again.');
      return false;
    }
  }, [provider, selectedChainId, getCurrentAddresses, xburnMinterContract]);

  const handleBurnXBURN = useCallback(async () => {
    if (!account || !signer || !xburnMinterContract) {
      toast.error('Please connect your wallet');
      return;
    }

    if (!xburnAmount || parseFloat(xburnAmount) <= 0) {
      toast.error('Please enter an amount to burn');
      return;
    }
    if (safelyCompareWithBalance(xburnAmount, xburnBalance)) {
      toast.error('Amount exceeds your balance');
      return;
    }
    // Lock the submit button before the first asynchronous wallet check.
    if (!xburnRequest.start('burn')) return;
    try {
      if (!(await validateChainConsistency())) return;
      const xburnMinterWithSigner = xburnMinterContract.connect(signer);
      const amountWei = ethers.utils.parseUnits(xburnAmount, 18);
      
      // Add gas parameters to improve reliability
      const gasPrice = await provider.getGasPrice();
      const adjustedGasPrice = gasPrice.mul(120).div(100);
      
      // Call the contract's burnXburn function instead of transferring to a dead wallet
      const tx = await sendChecked({
        contract: xburnMinterWithSigner,
        method: 'burnXburn',
        requireSimulation: true,
        args: [amountWei],
        overrides: { gasLimit: 1000000, gasPrice: adjustedGasPrice },
        chainId: selectedChainId,
        account
      });
      
      toast('Burn transaction submitted...', { icon: 'ℹ️' });
      await waitForSuccess(tx);
      
      setXburnAmount('');
      if (fetchBalances) await fetchBalances(true); 
      
      toast.success('XBURN burned successfully!');
    } catch (error) {
      console.error('Error burning XBURN:', error);
      toast.error(describeTxFailure('Error burning XBURN:', error));
    } finally {
      xburnRequest.finish();
    }
  }, [account, signer, xburnMinterContract, validateChainConsistency, xburnAmount, xburnBalance, provider, selectedChainId, fetchBalances]);

  // Monitor tab changes to reduce console logs
  useEffect(() => {
    console.log(`BurnPanel: Tab changed to ${activeTab}`);
  }, [activeTab]);

  // Only log rendering once, not for every re-render
  console.log(`BurnPanel: Rendering tab content for ${activeTab}`);

  // Remove unused activePanel variable - we render components directly in JSX

  return (
    <div className="burn-content">
      <MemoizedTabView activeTab={activeTab} setActiveTab={setActiveTab} />
      
      {activeTab === 'burnXEN' && (
        <MemoizedBurnXENTab
          xenBalance={xenBalance}
        />
      )}
      
      {activeTab === 'burnXBURN' && (
        <MemoizedBurnXBURNTab
          amount={xburnAmount} 
          setAmount={setXburnAmount} 
          balance={xburnBalance}
          isLoading={isLoading && activeTab === 'burnXBURN'} 
          handleBurn={handleBurnXBURN} 
          amountExceedsBalance={safelyCompareWithBalance(xburnAmount, xburnBalance)} 
        />
      )}
      
      {activeTab === 'swapBurn' && (
        <MemoizedSwapBurnTab
          progress={progress}
        />
      )}
      
      <MemoizedInstructions />
      <MemoizedInfoCards />
    </div>
  );
};

export default React.memo(BurnPanel);
