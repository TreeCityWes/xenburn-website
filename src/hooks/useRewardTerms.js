import { useEffect, useState } from 'react';
import { REWARD_ROUNDING } from '../utils/rewardEstimate';

const SECONDS_PER_DAY = 86400;
const RETRY_DELAYS = [1000, 3000];
const REFRESH_INTERVAL = 10 * 60 * 1000; // AMP drops once a day
const RETRY_AFTER_FAILURE = 60 * 1000;

const readTerms = async (contract, chainId) => {
  const assertChain = async () => {
    const network = await contract.provider.getNetwork();
    if (network.chainId !== chainId) throw new Error('Wallet is on a different network');
  };

  await assertChain();
  const [globalStats, ampStart, baseRatio, maxTerm] = await Promise.all([
    contract.getGlobalStats(),
    contract.AMP_START(),
    contract.BASE_RATIO(),
    contract.MAX_TERM(),
  ]);
  await assertChain();

  return {
    currentAMP: globalStats.currentAMP.toNumber(),
    ampStart: ampStart.toNumber(),
    baseRatio: baseRatio.toNumber(),
    maxTermDays: maxTerm.div(SECONDS_PER_DAY).toNumber(),
  };
};

/**
 * Reads the inputs of the reward formula from the selected chain's contract.
 * status: 'idle' (no contract yet), 'loading', 'ready' or 'unavailable'.
 */
export const useRewardTerms = (contract, chainId) => {
  const [state, setState] = useState({ contract: null, status: 'loading', terms: null });

  useEffect(() => {
    if (!contract || !REWARD_ROUNDING[chainId]) return undefined;

    let cancelled = false;
    let timer;
    const load = async (attempt = 0) => {
      try {
        const terms = await readTerms(contract, chainId);
        if (cancelled) return;
        setState({ contract, status: 'ready', terms });
        timer = setTimeout(load, REFRESH_INTERVAL);
      } catch (error) {
        if (cancelled) return;
        if (attempt < RETRY_DELAYS.length) {
          timer = setTimeout(() => load(attempt + 1), RETRY_DELAYS[attempt]);
          return;
        }
        console.warn('Could not read reward terms:', error);
        setState({ contract, status: 'unavailable', terms: null });
        timer = setTimeout(load, RETRY_AFTER_FAILURE);
      }
    };

    load();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [contract, chainId]);

  if (!contract) return { status: 'idle', terms: null };
  if (!REWARD_ROUNDING[chainId]) return { status: 'unavailable', terms: null };
  // Values read from a previous chain's contract must never be shown for this one.
  if (state.contract !== contract) return { status: 'loading', terms: null };
  return { status: state.status, terms: state.terms };
};
